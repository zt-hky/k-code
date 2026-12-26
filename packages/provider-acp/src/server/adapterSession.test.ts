import { assert, describe, it } from "@effect/vitest";
import {
  EnvironmentId,
  ProviderSessionId,
  ProviderTurnId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as AdapterHarness from "@t3tools/provider-testing/adapterHarness";
import { resolveSelfInvocation } from "@t3tools/shared/nodeRuntime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as TestClock from "effect/testing/TestClock";
import type * as EffectAcpSchema from "effect-acp/compat";

import {
  defaultAcpInitializeResult,
  makeFakeAcpRuntime,
  type FakeAcpRuntimeController,
  type FakeAcpRuntimeOptions,
} from "../testing.ts";
import {
  AcpProviderCapabilities,
  makeAcpAdapter,
  type AcpAdapterFlavor,
  type AcpAdapterOptions,
} from "./adapter.ts";

const layerTest = AdapterHarness.testLayer();
const DRIVER = ProviderDriverKind.make("acp-test");
const SESSION_ID = "mock-session-1";
const ONE_PIXEL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

interface OpenOptions {
  readonly flavor?: Partial<AcpAdapterFlavor>;
  readonly runtime?: FakeAcpRuntimeOptions;
  readonly runtimeMode?: "approval-required" | "full-access";
  readonly testHooks?: AcpAdapterOptions["testHooks"];
  readonly threadId?: ThreadId;
}

const open = Effect.fn("open")(function* (options: OpenOptions = {}) {
  const instanceId = ProviderInstanceId.make("acp-test");
  const threadId = options.threadId ?? ThreadId.make("thread-acp-session-test");
  const controllers: Array<FakeAcpRuntimeController> = [];
  const adapter = yield* makeAcpAdapter({
    instanceId,
    selfInvocation: yield* resolveSelfInvocation(),
    ...(options.testHooks === undefined ? {} : { testHooks: options.testHooks }),
    flavor: {
      driver: DRIVER,
      capabilities: AcpProviderCapabilities,
      ...options.flavor,
      makeRuntime: (runtimeInput) =>
        Effect.gen(function* () {
          const fake = yield* makeFakeAcpRuntime({
            sessionId: SESSION_ID,
            initializeResult: defaultAcpInitializeResult({ protocolVersion: 2 }),
            onPrompt: () => Effect.succeed({ stopReason: "end_turn" as const }),
            ...options.runtime,
          });
          controllers.push(fake.controller);
          yield* Effect.addFinalizer(() => fake.controller.close());
          return fake.attach(runtimeInput);
        }),
    },
  });
  const modelSelection: ModelSelection = { instanceId, model: "default" };
  const harness = yield* AdapterHarness.open(adapter, {
    threadId,
    providerSessionId: ProviderSessionId.make(`provider-session-${threadId}`),
    modelSelection,
    runtimeMode: options.runtimeMode ?? "full-access",
  });
  const thread = yield* harness.ensureThread();
  return { harness, thread, controller: () => controllers.at(-1)! };
});

/** A prompt that stays open until the agent is asked to cancel it. */
const hangingPrompt = Effect.gen(function* () {
  const cancelled = yield* Deferred.make<void>();
  return {
    onCancel: () => Deferred.succeed(cancelled, undefined).pipe(Effect.asVoid),
    onPrompt: () => Deferred.await(cancelled).pipe(Effect.as({ stopReason: "cancelled" as const })),
  } satisfies FakeAcpRuntimeOptions;
});

const toolFrame = (
  toolCallId: string,
  fields: Record<string, unknown>,
): EffectAcpSchema.SessionUpdate =>
  ({ sessionUpdate: "tool_call_update", toolCallId, ...fields }) as EffectAcpSchema.SessionUpdate;

const GENERIC_ID = "tool-call-generic-1";

/** The frames a generic agent sends for one task tool call that returns while its work goes on. */
const emitGenericTaskFrames = (ctrl: FakeAcpRuntimeController) =>
  Effect.gen(function* () {
    yield* ctrl.emitSessionUpdate(
      toolFrame(GENERIC_ID, { title: "Read File", kind: "read", status: "pending", rawInput: {} }),
    );
    yield* ctrl.emitSessionUpdate(toolFrame(GENERIC_ID, { status: "in_progress" }));
    yield* ctrl.emitSessionUpdate(
      toolFrame(GENERIC_ID, { status: "completed", rawOutput: { content: "package.json\n" } }),
    );
  });

const batchChildren = (
  statuses: readonly ["running" | "completed" | "cancelled", "running" | "completed" | "cancelled"],
  extra: (index: number) => Record<string, unknown> = () => ({}),
) =>
  statuses.map((status, index) => ({
    nativeTaskId: `task-generic-1:batch:${index}`,
    prompt: index === 0 ? "a" : "b",
    title: index === 0 ? "Agent A" : "Agent B",
    model: null,
    status,
    childSessionId: null,
    result: status === "completed" ? "B_DONE" : null,
    ...extra(index),
  }));

describe("ACP session steering", () => {
  const steeringInit = defaultAcpInitializeResult({
    protocolVersion: 2,
    _meta: { steering: { supported: true } },
  });
  const steeringRuntime = (outcome: "injected" | "promptRequired" | "failed") =>
    Effect.gen(function* () {
      const hanging = yield* hangingPrompt;
      return {
        ...hanging,
        initializeResult: steeringInit,
        onRequest: (method, payload, ctrl) => {
          if (method !== "_session/steering") return Effect.succeed({});
          const steered =
            typeof payload === "object" && payload !== null && "prompt" in payload
              ? JSON.stringify(payload.prompt)
              : "";
          return (
            outcome === "injected"
              ? ctrl.emitSessionUpdate({
                  sessionUpdate: "agent_message_chunk",
                  content: { type: "text", text: `steered: ${steered}` },
                })
              : Effect.void
          ).pipe(Effect.as({ outcome }));
        },
      } satisfies FakeAcpRuntimeOptions;
    });

  it.effect("delivers a steer through _session/steering when the agent advertises it", () =>
    Effect.gen(function* () {
      const acp = yield* open({
        flavor: { supportsSessionSteering: true },
        runtime: yield* steeringRuntime("injected"),
      });
      assert.isTrue(acp.harness.capabilities.turns.supportsActiveSteering);
      const turn = yield* acp.thread.startTurn("hello");
      yield* turn.awaitStarted();
      yield* turn.steer("steer me");
      yield* acp.harness.awaitEvent(
        (event): event is Extract<typeof event, { type: "turn_item.updated" }> =>
          event.type === "turn_item.updated" &&
          event.turnItem.type === "assistant_message" &&
          event.turnItem.text.includes("steer me"),
        "the steered reply",
      );
      yield* turn.interrupt();
      assert.equal((yield* turn.awaitTerminal()).status, "interrupted");
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect.each(["promptRequired", "failed"] as const)(
    "fails a steer when the agent answers %s",
    (outcome) =>
      Effect.gen(function* () {
        const acp = yield* open({
          flavor: { supportsSessionSteering: true },
          runtime: yield* steeringRuntime(outcome),
        });
        const turn = yield* acp.thread.startTurn("hello");
        yield* turn.awaitStarted();
        const error = yield* turn.steer("steer me").pipe(Effect.flip);
        assert.instanceOf(error, ProviderAdapter.ProviderAdapterSteerRunError);
        yield* turn.interrupt();
        yield* turn.awaitTerminal();
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect("fails a steer aimed at a turn that is not active", () =>
    Effect.gen(function* () {
      const acp = yield* open({
        flavor: { supportsSessionSteering: true },
        runtime: yield* steeringRuntime("injected"),
      });
      const turn = yield* acp.thread.startTurn("hello");
      yield* turn.awaitStarted();
      const error = yield* turn
        .steer("steer me", { providerTurnId: ProviderTurnId.make("stale-turn") })
        .pipe(Effect.flip);
      assert.instanceOf(error, ProviderAdapter.ProviderAdapterSteerRunError);
      yield* turn.interrupt();
      yield* turn.awaitTerminal();
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("keeps steering unsupported for a flavor that does not opt in", () =>
    Effect.gen(function* () {
      const acp = yield* open({ runtime: yield* steeringRuntime("injected") });
      assert.isFalse(acp.harness.capabilities.turns.supportsActiveSteering);
      const turn = yield* acp.thread.startTurn("hello");
      yield* turn.awaitStarted();
      const error = yield* turn.steer("steer me").pipe(Effect.flip);
      assert.instanceOf(error, ProviderAdapter.ProviderAdapterSteerRunUnsupportedError);
      yield* turn.interrupt();
      yield* turn.awaitTerminal();
    }).pipe(Effect.provide(layerTest)),
  );
});

describe("ACP usage", () => {
  const providerTurnUsages = (acp: { readonly harness: AdapterHarness.AdapterHarness }) =>
    acp.harness
      .eventsOf("provider_turn.updated")
      .flatMap((event) =>
        event.providerTurn.tokenUsage === undefined
          ? []
          : [{ status: event.providerTurn.status, usage: event.providerTurn.tokenUsage }],
      );

  it.effect("reports the usage the agent returns for a prompt on the provider turn", () =>
    Effect.gen(function* () {
      const acp = yield* open({
        runtime: {
          onPrompt: () =>
            Effect.succeed({
              stopReason: "end_turn" as const,
              usage: { inputTokens: 120, outputTokens: 30, totalTokens: 150, cachedReadTokens: 40 },
            }),
        },
      });
      yield* acp.thread.turn("hello");
      assert.deepInclude(providerTurnUsages(acp).at(-1)?.usage, {
        inputTokens: 120,
        outputTokens: 30,
        cachedInputTokens: 40,
        usedTokens: 150,
      });
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("reports context usage on the running turn when the agent sends it mid-turn", () =>
    Effect.gen(function* () {
      const acp = yield* open({
        runtime: {
          onPrompt: (_payload, _options, ctrl) =>
            ctrl
              .emitSessionUpdate({ sessionUpdate: "usage_update", used: 2_500, size: 10_000 })
              .pipe(Effect.as({ stopReason: "end_turn" as const })),
        },
      });
      yield* acp.thread.turn("hello");
      assert.deepEqual(
        providerTurnUsages(acp)
          .filter((entry) => entry.status === "running")
          .map(({ usage }) => ({ usedTokens: usage.usedTokens, maxTokens: usage.maxTokens })),
        [{ usedTokens: 2_500, maxTokens: 10_000 }],
      );
    }).pipe(Effect.provide(layerTest)),
  );
});

describe("ACP live session state", () => {
  const breakdown = {
    fixed: [{ id: "systemPrompt", label: "System prompt", tokens: 400 }],
    conversation: [{ id: "user", label: "User messages", tokens: 600 }],
  };
  const pins = { anthropic: { hash: "hash-1", recordedAt: "2026-11-01T03:00:00.000Z" } };
  const usageUpdate = {
    sessionUpdate: "usage_update",
    used: 2_500,
    size: 10_000,
  } as EffectAcpSchema.SessionUpdate;
  const usageRuntime: FakeAcpRuntimeOptions = {
    onPrompt: (_payload, _options, ctrl) =>
      ctrl.emitSessionUpdate(usageUpdate).pipe(Effect.as({ stopReason: "end_turn" as const })),
  };

  it.effect("shows the context and serving account of an idle session before any turn", () =>
    Effect.gen(function* () {
      const acp = yield* open({
        flavor: {
          readLiveSessionState: () =>
            Effect.succeed({
              contextUsage: {
                usedTokens: 1_000,
                maxTokens: 10_000,
                autoCompactThreshold: 8_000,
                contextBreakdown: breakdown,
              },
              nativeMetadata: { accountPins: pins },
            }),
        },
        runtime: usageRuntime,
      });
      const providerThread = acp.thread.currentProviderThread();
      assert.deepEqual(providerThread.contextUsage, {
        usedTokens: 1_000,
        maxTokens: 10_000,
        autoCompactThreshold: 8_000,
        contextBreakdown: breakdown,
      });
      assert.deepEqual(providerThread.nativeMetadata?.accountPins, pins);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("keeps the breakdown and threshold when a later usage_update carries none", () =>
    Effect.gen(function* () {
      let reads = 0;
      const acp = yield* open({
        flavor: {
          readLiveSessionState: () =>
            Effect.succeed(
              reads++ > 0
                ? undefined
                : {
                    contextUsage: {
                      usedTokens: 1_000,
                      maxTokens: 10_000,
                      autoCompactThreshold: 8_000,
                      contextBreakdown: breakdown,
                    },
                  },
            ),
        },
        runtime: usageRuntime,
      });
      yield* acp.thread.turn("hello");
      const usages = acp.harness
        .eventsOf("provider_turn.updated")
        .flatMap((event) => (event.providerTurn.tokenUsage ? [event.providerTurn.tokenUsage] : []));
      assert.isAbove(usages.length, 0);
      for (const usage of usages) {
        assert.deepEqual(
          {
            usedTokens: usage.usedTokens,
            autoCompactThreshold: usage.autoCompactThreshold,
            contextBreakdown: usage.contextBreakdown,
          },
          { usedTokens: 2_500, autoCompactThreshold: 8_000, contextBreakdown: breakdown },
        );
      }
      assert.deepEqual(
        acp.harness.eventsOf("provider_thread.updated").at(-1)?.providerThread.contextUsage
          ?.contextBreakdown,
        breakdown,
      );
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("publishes the live context and account while the turn is still running", () =>
    Effect.gen(function* () {
      const acp = yield* open({
        flavor: {
          readLiveSessionState: (_sessionId, options) =>
            Effect.succeed(
              options?.force === true
                ? undefined
                : {
                    contextUsage: { usedTokens: 2_600, contextBreakdown: breakdown },
                    nativeMetadata: { accountPins: pins },
                  },
            ),
        },
        runtime: {
          // The live state is read on updates other than usage_update itself.
          onPrompt: (_payload, _options, ctrl) =>
            ctrl.emitSessionUpdate(usageUpdate).pipe(
              Effect.andThen(
                ctrl.emitSessionUpdate({
                  sessionUpdate: "agent_message_chunk",
                  content: { type: "text", text: "working" },
                }),
              ),
              Effect.as({ stopReason: "end_turn" as const }),
            ),
        },
      });
      yield* acp.thread.turn("hello");
      const events = acp.harness.events();
      const settledAt = events.findIndex(
        (event) =>
          event.type === "provider_turn.updated" && event.providerTurn.status !== "running",
      );
      const pinnedAt = events.findIndex(
        (event) =>
          event.type === "provider_thread.updated" &&
          event.providerThread.nativeMetadata?.accountPins?.anthropic !== undefined,
      );
      assert.isAtLeast(pinnedAt, 0);
      assert.isBelow(pinnedAt, settledAt);
      const running = acp.harness
        .eventsOf("provider_turn.updated")
        .flatMap((event) =>
          event.providerTurn.status === "running" && event.providerTurn.tokenUsage
            ? [event.providerTurn.tokenUsage]
            : [],
        );
      assert.deepEqual(
        running.map(({ usedTokens, maxTokens, contextBreakdown }) => ({
          usedTokens,
          maxTokens,
          contextBreakdown,
        })),
        [
          { usedTokens: 2_500, maxTokens: 10_000, contextBreakdown: undefined },
          { usedTokens: 2_600, maxTokens: 10_000, contextBreakdown: breakdown },
        ],
      );
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("refreshes the live context on a timer while the agent sends nothing", () =>
    Effect.gen(function* () {
      let liveTokens: number | undefined;
      const acp = yield* open({
        flavor: {
          readLiveSessionState: (_sessionId, options) =>
            Effect.sync(() =>
              options?.force === true || liveTokens === undefined
                ? undefined
                : { contextUsage: { usedTokens: liveTokens } },
            ),
        },
        runtime: yield* hangingPrompt,
      });
      const turn = yield* acp.thread.startTurn("hello");
      yield* turn.awaitStarted();
      liveTokens = 4_200;
      yield* TestClock.adjust("2 seconds");
      yield* acp.harness.awaitEventOf(
        "provider_thread.updated",
        (event) => event.providerThread.contextUsage?.usedTokens === 4_200,
        "the refreshed context",
      );
      yield* turn.interrupt();
      yield* turn.awaitTerminal();
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("counts a running turn's tokens, and keeps them when its prompt reports none", () =>
    Effect.gen(function* () {
      const tokens = (scale: number) => ({
        totalTokens: 115 * scale,
        inputTokens: 5 * scale,
        outputTokens: 10 * scale,
        cachedReadTokens: 80 * scale,
        cachedWriteTokens: 20 * scale,
        thoughtTokens: 0,
      });
      // Spent before this turn, so the turn must not count it.
      let sessionTokens = tokens(1);
      const acp = yield* open({
        flavor: {
          promptUsageExcludesCache: true,
          readLiveSessionState: () => Effect.sync(() => ({ sessionTokens })),
        },
        runtime: yield* hangingPrompt,
      });
      const turn = yield* acp.thread.startTurn("hello");
      yield* turn.awaitStarted();
      sessionTokens = tokens(3);
      yield* TestClock.adjust("2 seconds");
      const running = yield* acp.harness.awaitEventOf(
        "provider_turn.updated",
        (event) => event.providerTurn.turnTokenUsage?.inputTokens !== undefined,
        "the running turn's tokens",
      );
      const counted = {
        usageScope: "main_agent",
        usageStatus: "partial",
        hasSubagents: false,
        inputTokens: 210,
        outputTokens: 20,
        cachedInputTokens: 160,
        cacheCreationTokens: 40,
        reasoningTokens: 0,
      } as const;
      assert.equal(running.providerTurn.status, "running");
      assert.deepEqual(running.providerTurn.turnTokenUsage, counted);
      yield* turn.interrupt();
      yield* turn.awaitTerminal();
      const settled = acp.harness.eventsOf("provider_turn.updated").at(-1)?.providerTurn;
      assert.notEqual(settled?.status, "running");
      assert.deepInclude(settled?.turnTokenUsage, counted);
    }).pipe(Effect.provide(layerTest)),
  );
});

describe("ACP assistant images", () => {
  const imageRuntime = (mimeType: string): FakeAcpRuntimeOptions => ({
    onPrompt: (_payload, _options, ctrl) =>
      Effect.gen(function* () {
        yield* ctrl.emitSessionUpdate({
          sessionUpdate: "agent_message_chunk",
          messageId: "m1",
          content: { type: "image", data: ONE_PIXEL_PNG_BASE64, mimeType },
        });
        yield* ctrl.emitSessionUpdate({
          sessionUpdate: "agent_message_chunk",
          messageId: "m1",
          content: { type: "text", text: "done" },
        });
        return { stopReason: "end_turn" as const };
      }),
  });
  const lastAssistant = (acp: { readonly harness: AdapterHarness.AdapterHarness }) =>
    acp.harness
      .eventsOf("turn_item.updated")
      .flatMap((event) => (event.turnItem.type === "assistant_message" ? [event.turnItem] : []))
      .at(-1);

  it.effect("stores an agent-generated image as an assistant message attachment", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const host = yield* ProviderHost.ProviderHost;
      const acp = yield* open({ runtime: imageRuntime("image/png") });
      yield* acp.thread.turn("draw");
      const item = lastAssistant(acp);
      assert.equal(item?.text, "done");
      const attachment = item?.attachments?.[0];
      assert.equal(attachment?.type, "image");
      assert.equal(attachment?.name, "image-1.png");
      assert.isFalse(attachment?.id.endsWith("-png"));
      assert.isTrue(
        yield* fileSystem.exists(path.join(host.paths.attachmentsDir, attachment?.id ?? "missing")),
      );
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("keeps the placeholder text for an image type that cannot be stored", () =>
    Effect.gen(function* () {
      const acp = yield* open({ runtime: imageRuntime("image/svg+xml") });
      yield* acp.thread.turn("draw");
      const item = lastAssistant(acp);
      assert.include(item?.text ?? "", "[ACP image (image/svg+xml)]");
      assert.deepEqual(item?.attachments ?? [], []);
    }).pipe(Effect.provide(layerTest)),
  );
});

describe("ACP interrupted requests", () => {
  it.effect("cancels a pending permission request when its handler is interrupted", () =>
    Effect.gen(function* () {
      const acp = yield* open({
        runtimeMode: "approval-required",
        runtime: yield* hangingPrompt,
      });
      const turn = yield* acp.thread.startTurn("hello");
      yield* turn.awaitStarted();
      const permission = yield* acp
        .controller()
        .requestPermission({
          sessionId: SESSION_ID,
          toolCall: { toolCallId: "cancel-permission-tool", title: "Cancel me" },
          options: [{ optionId: "allow-once", name: "Allow once", kind: "allow_once" }],
        })
        .pipe(Effect.forkScoped);
      yield* turn.awaitRequest();
      yield* Fiber.interrupt(permission);
      const seen = new Set<string>();
      yield* acp.harness.awaitMatchingEvent((event) => {
        if (event.type === "runtime_request.updated" && event.runtimeRequest.status === "cancelled")
          seen.add("runtime_request");
        else if (
          event.type === "node.updated" &&
          event.node.runtimeRequestId !== null &&
          event.node.status === "cancelled"
        )
          seen.add("node");
        else if (
          event.type === "turn_item.updated" &&
          event.turnItem.type === "approval_request" &&
          event.turnItem.status === "cancelled"
        )
          seen.add("turn_item");
        return seen.size === 3;
      }, "the cancelled request, node and approval item");
      yield* turn.interrupt();
      yield* turn.awaitTerminal();
    }).pipe(Effect.provide(layerTest)),
  );
});

describe("ACP subagents from the flavor", () => {
  it.effect("projects subagent progress, reasoning effort and usage from the flavor update", () =>
    Effect.gen(function* () {
      const usage = { tokens: 1_200, costUsd: 0.04, toolCount: 3 };
      let updates = 0;
      const promptSettled = yield* Deferred.make<void>();
      const acp = yield* open({
        testHooks: {
          afterPromptSettledWithBackgroundWork: () =>
            Deferred.succeed(promptSettled, undefined).pipe(Effect.asVoid),
        },
        flavor: {
          deferFinalizeForBackgroundWork: true,
          extractSubagentUpdate: (toolCall) => {
            if (toolCall.toolCallId !== GENERIC_ID) return undefined;
            updates += 1;
            return {
              nativeTaskId: "task-generic-1",
              prompt: "background subagent",
              title: "background subagent",
              model: "child-model",
              status: "running",
              childSessionId: null,
              result: null,
              reasoningEffort: "high",
              ...(updates === 1
                ? { progress: "bash: vp test run", usage }
                : { progress: "bash: vp check" }),
            };
          },
        },
        runtime: {
          onPrompt: (_payload, _options, ctrl) =>
            emitGenericTaskFrames(ctrl).pipe(Effect.as({ stopReason: "end_turn" as const })),
        },
      });
      const turn = yield* acp.thread.startTurn("go");
      yield* Deferred.await(promptSettled);
      const first = (yield* acp.harness.awaitEventOf("subagent.updated", () => true)).subagent;
      assert.equal(first.progress, "bash: vp test run");
      assert.equal(first.modelSelection?.model, "child-model");
      assert.deepStrictEqual(first.usage, usage);
      const later = yield* acp.harness.awaitEventOf(
        "subagent.updated",
        (event) => event.subagent.progress === "bash: vp check",
        "the later progress",
      );
      assert.deepStrictEqual(later.subagent.usage, usage);
      yield* turn.interrupt();
      yield* turn.awaitTerminal();
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("projects each child of one tool call as its own subagent thread", () =>
    Effect.gen(function* () {
      const promptSettled = yield* Deferred.make<void>();
      const acp = yield* open({
        testHooks: {
          afterPromptSettledWithBackgroundWork: () =>
            Deferred.succeed(promptSettled, undefined).pipe(Effect.asVoid),
        },
        flavor: {
          deferFinalizeForBackgroundWork: true,
          extractSubagentUpdate: (toolCall) =>
            toolCall.toolCallId !== GENERIC_ID
              ? undefined
              : {
                  nativeTaskId: "task-generic-1",
                  prompt: "1. a\n2. b",
                  title: "2 agents",
                  model: null,
                  status: "running",
                  childSessionId: null,
                  result: null,
                  children: batchChildren(["running", "completed"], (index) =>
                    index === 0 ? { progress: "a-progress" } : {},
                  ),
                },
        },
        runtime: {
          onPrompt: (_payload, _options, ctrl) =>
            emitGenericTaskFrames(ctrl).pipe(Effect.as({ stopReason: "end_turn" as const })),
        },
      });
      const turn = yield* acp.thread.startTurn("go");
      yield* Deferred.await(promptSettled);
      yield* acp.harness.awaitEventOf(
        "subagent.updated",
        (event) => event.subagent.nativeTaskRef?.nativeId === "task-generic-1:batch:1",
        "the second child",
      );
      const latest = new Map(
        acp.harness
          .eventsOf("subagent.updated")
          .map((event) => [event.subagent.nativeTaskRef?.nativeId ?? "", event.subagent]),
      );
      const first = latest.get("task-generic-1:batch:0");
      const second = latest.get("task-generic-1:batch:1");
      assert.equal(first?.status, "running");
      assert.equal(first?.progress, "a-progress");
      assert.equal(first?.prompt, "a");
      assert.equal(second?.status, "completed");
      assert.equal(second?.result, "B_DONE");
      assert.notEqual(first?.childThreadId, second?.childThreadId);
      assert.isAtLeast(acp.harness.eventsOf("app_thread.created").length, 2);
      yield* turn.interrupt();
      yield* turn.awaitTerminal();
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("stops one batch child through the flavor hook using its transcript agent ids", () =>
    Effect.gen(function* () {
      const promptSettled = yield* Deferred.make<void>();
      const stops: Array<{ sessionId: string; agentIds: ReadonlyArray<string> }> = [];
      const acp = yield* open({
        testHooks: {
          afterPromptSettledWithBackgroundWork: () =>
            Deferred.succeed(promptSettled, undefined).pipe(Effect.asVoid),
        },
        flavor: {
          deferFinalizeForBackgroundWork: true,
          readChildAgentTranscript: ({ fromByte }) =>
            Effect.succeed({
              entries: [],
              nextByte: 1,
              ...(fromByte > 0
                ? {}
                : { usage: { totalTokens: 115, inputTokens: 105, outputTokens: 10 } }),
            }),
          stopSubagent: (input) =>
            Effect.sync(() => {
              stops.push(input);
            }),
          extractSubagentUpdate: (toolCall) =>
            toolCall.toolCallId !== GENERIC_ID
              ? undefined
              : {
                  nativeTaskId: "task-generic-1",
                  prompt: "1. a\n2. b",
                  title: "2 agents",
                  model: null,
                  status: "running",
                  childSessionId: null,
                  result: null,
                  children: batchChildren(["running", "completed"], (index) => ({
                    transcriptAgentIds: [index === 0 ? "0-A" : "1-B"],
                  })),
                },
        },
        runtime: {
          onPrompt: (_payload, _options, ctrl) =>
            emitGenericTaskFrames(ctrl).pipe(Effect.as({ stopReason: "end_turn" as const })),
        },
      });
      yield* acp.thread.startTurn("go");
      yield* Deferred.await(promptSettled);
      yield* acp.harness.awaitEventOf(
        "subagent.updated",
        (event) => event.subagent.nativeTaskRef?.nativeId === "task-generic-1:batch:1",
        "the second child",
      );
      // The child's own transcript is what splits its tokens; rereads must not add them twice.
      assert.deepInclude(
        acp.harness
          .eventsOf("subagent.updated")
          .filter((event) => event.subagent.nativeTaskRef?.nativeId === "task-generic-1:batch:0")
          .at(-1)?.subagent.usage,
        { inputTokens: 105, outputTokens: 10 },
      );
      const stopTask = acp.harness.session.stopTask;
      assert.isDefined(stopTask);
      const providerThread = acp.thread.currentProviderThread();
      yield* stopTask!({ providerThread, taskId: "task-generic-1:batch:0" });
      assert.deepStrictEqual(
        stops.map((stop) => stop.agentIds),
        [["0-A"]],
      );
      const finished = yield* stopTask!({
        providerThread,
        taskId: "task-generic-1:batch:1",
      }).pipe(Effect.exit);
      assert.equal(finished._tag, "Failure");
      const unknown = yield* stopTask!({
        providerThread,
        taskId: "task-generic-1:batch:9",
      }).pipe(Effect.exit);
      assert.equal(unknown._tag, "Failure");
      assert.equal(stops.length, 1);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("settles batch children from a post-return frame that omits the tool input", () =>
    Effect.gen(function* () {
      const acp = yield* open({
        flavor: {
          extractSubagentUpdate: (toolCall) => {
            // Like omp, only what the call's first frame carried identifies it as a task.
            if (toolCall.toolCallId !== GENERIC_ID) return undefined;
            if (toolCall.data.title !== "Read File") return undefined;
            const settled =
              (toolCall.data.rawOutput as { readonly settled?: boolean } | undefined)?.settled ===
              true;
            return {
              nativeTaskId: "task-generic-1",
              prompt: "1. a\n2. b",
              title: "2 agents",
              model: null,
              status: settled ? "cancelled" : "running",
              childSessionId: null,
              result: null,
              children: batchChildren(
                settled ? ["cancelled", "completed"] : ["running", "running"],
              ),
            };
          },
        },
        runtime: {
          onPrompt: (_payload, _options, ctrl) =>
            emitGenericTaskFrames(ctrl).pipe(Effect.as({ stopReason: "end_turn" as const })),
        },
      });
      yield* acp.thread.turn("go");
      yield* acp
        .controller()
        .emitSessionUpdate(
          toolFrame(GENERIC_ID, { status: "failed", rawOutput: { settled: true } }),
        );
      const latest = () =>
        new Map(
          acp.harness
            .eventsOf("subagent.updated")
            .map((event) => [event.subagent.nativeTaskRef?.nativeId ?? "", event.subagent.status]),
        );
      yield* acp.harness.awaitEventOf(
        "subagent.updated",
        () =>
          latest().get("task-generic-1:batch:0") === "cancelled" &&
          latest().get("task-generic-1:batch:1") === "completed",
        "the settled children",
      );
      assert.equal(latest().get("task-generic-1:batch:0"), "cancelled");
      assert.equal(latest().get("task-generic-1:batch:1"), "completed");
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("applies a late result and usage to a child already completed by progress", () =>
    Effect.gen(function* () {
      const finalUsage = { tokens: 900, costUsd: 0.02, toolCount: 2 };
      const acp = yield* open({
        flavor: {
          deferFinalizeForBackgroundWork: true,
          extractSubagentUpdate: (toolCall) => {
            if (toolCall.toolCallId !== GENERIC_ID) return undefined;
            const phase =
              toolCall.status === "completed"
                ? "final"
                : toolCall.status === "inProgress"
                  ? "progress-done"
                  : "running";
            return {
              nativeTaskId: "task-generic-1",
              prompt: "1. a",
              title: "1 agent",
              model: null,
              status: "running",
              childSessionId: null,
              result: null,
              children: [
                {
                  nativeTaskId: "task-generic-1:batch:0",
                  prompt: "a",
                  title: "Agent A",
                  model: null,
                  status: phase === "running" ? "running" : "completed",
                  childSessionId: null,
                  result: phase === "final" ? "A_FINAL" : null,
                  ...(phase === "final" ? { usage: finalUsage } : {}),
                },
              ],
            };
          },
        },
        runtime: {
          onPrompt: (_payload, _options, ctrl) =>
            emitGenericTaskFrames(ctrl).pipe(Effect.as({ stopReason: "end_turn" as const })),
        },
      });
      const turn = yield* acp.thread.startTurn("go");
      const last = yield* acp.harness.awaitEventOf(
        "subagent.updated",
        (event) => event.subagent.result === "A_FINAL",
        "the late result",
      );
      assert.equal(last.subagent.status, "completed");
      assert.deepStrictEqual(last.subagent.usage, finalUsage);
      yield* turn.interrupt();
      yield* turn.awaitTerminal();
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("projects a child's own transcript, reading only what it appended since", () =>
    Effect.gen(function* () {
      const reads: Array<number> = [];
      const promptSettled = yield* Deferred.make<void>();
      const acp = yield* open({
        testHooks: {
          afterPromptSettledWithBackgroundWork: () =>
            Deferred.succeed(promptSettled, undefined).pipe(Effect.asVoid),
        },
        flavor: {
          deferFinalizeForBackgroundWork: true,
          readChildAgentTranscript: ({ fromByte }) =>
            Effect.sync(() => {
              reads.push(fromByte);
              return fromByte === 0
                ? {
                    entries: [
                      { type: "reasoning" as const, nativeId: "r1", text: "Considering options" },
                      { type: "assistant" as const, nativeId: "a1", text: "Found it" },
                    ],
                    nextByte: 42,
                  }
                : { entries: [], nextByte: fromByte };
            }),
          extractSubagentUpdate: (toolCall) =>
            toolCall.toolCallId !== GENERIC_ID
              ? undefined
              : {
                  nativeTaskId: "task-generic-1",
                  prompt: "a",
                  title: "Agent A",
                  model: null,
                  status: "running",
                  childSessionId: null,
                  result: null,
                  transcriptAgentIds: ["0-A"],
                  progress: "reading",
                },
        },
        runtime: {
          onPrompt: (_payload, _options, ctrl) =>
            emitGenericTaskFrames(ctrl).pipe(Effect.as({ stopReason: "end_turn" as const })),
        },
      });
      const turn = yield* acp.thread.startTurn("go");
      yield* Deferred.await(promptSettled);
      yield* acp.harness.awaitMatchingEvent(
        (event) =>
          event.type === "turn_item.updated" &&
          event.turnItem.type === "assistant_message" &&
          event.turnItem.text === "Found it",
        "the child's reply",
      );
      const childTypes = acp.harness
        .eventsOf("turn_item.updated")
        .filter((event) => event.turnItem.runId === null)
        .map((event) => event.turnItem.type);
      assert.include(childTypes, "reasoning");
      assert.equal(reads[0], 0);
      assert.isTrue(reads.slice(1).every((from) => from === 42));
      yield* turn.interrupt();
      yield* turn.awaitTerminal();
    }).pipe(Effect.provide(layerTest)),
  );
});

describe("ACP instruction sections", () => {
  const sendPlain = (runtimeInfo: boolean) =>
    Effect.gen(function* () {
      const threadId = ThreadId.make(`thread-instruction-toggles-${runtimeInfo}`);
      const instanceId = ProviderInstanceId.make("acp-test");
      yield* (yield* McpProviderSessions.McpProviderSessions).set({
        environmentId: EnvironmentId.make("environment-instruction-toggles"),
        threadId,
        providerSessionId: `mcp-session-instruction-toggles-${runtimeInfo}`,
        providerInstanceId: instanceId,
        endpoint: "http://127.0.0.1:43123/mcp",
        authorizationHeader: "Bearer instruction-toggle-token",
        browserToolsAvailable: true,
      });
      const acp = yield* open({
        threadId,
        flavor: {
          instructionSections: {
            interactionMode: false,
            t3Tools: false,
            runtimeInfo,
            pullRequestLinking: false,
          },
        },
      });
      yield* acp.thread.turn("Plain request.");
      return (acp.controller().prompts().at(0)?.prompt ?? []).flatMap((block) =>
        block.type === "text" ? [block.text] : [],
      );
    });

  it.effect("sends the request verbatim when every instruction kind is off", () =>
    Effect.gen(function* () {
      assert.deepEqual(yield* sendPlain(false), ["Plain request."]);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("sends only runtime info when the other instruction kinds are off", () =>
    Effect.gen(function* () {
      const blocks = yield* sendPlain(true);
      assert.equal(blocks[0], "Plain request.");
      assert.equal(blocks.length, 2);
      assert.isTrue((blocks[1] ?? "").startsWith("<runtime_info>"));
      assert.notInclude(blocks.join("\n"), "<pull_request_linking>");
    }).pipe(Effect.provide(layerTest)),
  );
});
