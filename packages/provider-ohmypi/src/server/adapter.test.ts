import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { ProviderSessionId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as AcpRegistrySupport from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import { defaultAcpInitializeResult, makeFakeAcpRuntime } from "@t3tools/provider-acp/testing";
import type {
  FakeAcpRuntimeController,
  FakeAcpRuntimeOptions,
} from "@t3tools/provider-acp/testing";
import * as AdapterHarness from "@t3tools/provider-testing/adapterHarness";
import * as TestProviderHost from "@t3tools/provider-testing/TestProviderHost";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveSelfInvocation } from "@t3tools/shared/nodeRuntime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type * as EffectAcpSchema from "effect-acp/compat";

import { OhMyPiSettings } from "../settings.ts";
import { makeOhMyPiAdapter } from "./adapter.ts";

const layerTest = AdapterHarness.testLayer();
const SESSION_ID = "omp-session-1";
const PLAN_MARKDOWN = "# Demo plan\n\n- Step one\n- Step two\n";
const decodeSettings = Schema.decodeSync(OhMyPiSettings);

// The runtime is injected, so the catalog is never asked to resolve a binary.
const catalogLayer = Layer.effect(
  AcpRegistrySupport.AcpRegistryCatalog,
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-omp-catalog-" });
    return yield* AcpRegistrySupport.makeAcpRegistryCatalog({
      cacheDir: directory,
      toolsDir: `${directory}/tools`,
    });
  }),
).pipe(
  Layer.provide(
    Layer.mergeAll(
      NodeServices.layer,
      NodeCrypto.layer,
      TestProviderHost.layer().pipe(
        Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
      ),
      Layer.succeed(HostProcess.Platform, "linux"),
      Layer.succeed(HostProcess.Architecture, "x64"),
      Layer.succeed(HostProcess.LinuxLibc, "gnu"),
      Layer.succeed(HostProcess.Environment, {}),
      Layer.succeed(HostProcess.HomeDirectory, "/nonexistent"),
      Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make(() => Effect.die("the runtime is injected")),
      ),
    ),
  ),
);

const open = Effect.fn("openOmp")(function* (input: {
  readonly interactionMode?: "default" | "plan";
  readonly settings?: Partial<OhMyPiSettings>;
  readonly runtime: FakeAcpRuntimeOptions;
}) {
  const instanceId = ProviderInstanceId.make("omp-test");
  const controllers: Array<FakeAcpRuntimeController> = [];
  const adapter = yield* makeOhMyPiAdapter({
    instanceId,
    settings: decodeSettings({ ...input.settings }),
    environment: {},
    selfInvocation: yield* resolveSelfInvocation(),
    makeRuntime: (runtimeInput) =>
      Effect.gen(function* () {
        const fake = yield* makeFakeAcpRuntime({
          sessionId: SESSION_ID,
          initializeResult: defaultAcpInitializeResult({ protocolVersion: 2 }),
          ...input.runtime,
        });
        controllers.push(fake.controller);
        yield* Effect.addFinalizer(() => fake.controller.close());
        return fake.attach(runtimeInput);
      }),
  }).pipe(Effect.provide(catalogLayer));
  const modelSelection: ModelSelection = { instanceId, model: "default" };
  const threadId = ThreadId.make("thread-omp-test");
  const harness = yield* AdapterHarness.open(adapter, {
    threadId,
    providerSessionId: ProviderSessionId.make("provider-session-omp-test"),
    modelSelection,
    runtimeMode: "full-access",
    interactionMode: input.interactionMode ?? "default",
  });
  const thread = yield* harness.ensureThread();
  return { harness, thread, controller: () => controllers.at(-1)! };
});

/** omp writes the plan file, then asks its own approval question; `stall` leaves the question out. */
const planGateRuntime = (mode: "ask" | "stall") =>
  Effect.gen(function* () {
    const cancelled = yield* Deferred.make<void>();
    return {
      onCancel: () => Deferred.succeed(cancelled, undefined).pipe(Effect.asVoid),
      onPrompt: (_payload, _options, ctrl) =>
        Effect.gen(function* () {
          yield* ctrl.emitSessionUpdate({
            sessionUpdate: "tool_call_update",
            toolCallId: "omp-plan-write-1",
            title: "Write local://demo-plan.md",
            kind: "edit",
            status: "completed",
            rawInput: { path: "local://demo-plan.md", content: PLAN_MARKDOWN },
          } as EffectAcpSchema.SessionUpdate);
          if (mode === "ask") {
            const approval = yield* ctrl.requestElicitation({
              sessionId: SESSION_ID,
              message: 'Approve plan "Demo plan" and start implementation?\n# Demo plan\n…',
              mode: "form",
              requestedSchema: {
                type: "object",
                properties: {
                  value: { type: "string", enum: ["Approve and execute", "Refine plan"] },
                },
                required: ["value"],
              },
            });
            if (approval.action === "accept") return { stopReason: "end_turn" as const };
          }
          yield* Deferred.await(cancelled);
          return { stopReason: "cancelled" as const };
        }),
    } satisfies FakeAcpRuntimeOptions;
  });

describe("omp plan approval", () => {
  it.effect("captures the approval gate as a proposed plan and completes the plan run", () =>
    Effect.gen(function* () {
      const omp = yield* open({
        interactionMode: "plan",
        runtime: yield* planGateRuntime("ask"),
      });
      const { terminal } = yield* omp.thread.turn("plan it");
      const plans = omp.harness
        .eventsOf("plan.updated")
        .flatMap((event) => (event.plan.kind === "proposed_plan" ? [event.plan] : []));
      assert.deepEqual(
        plans.map((plan) => plan.status),
        ["active"],
      );
      assert.deepEqual(
        plans.map((plan) => plan.markdown),
        ["# Demo plan\n\n- Step one\n- Step two"],
      );
      assert.isFalse(
        omp.harness
          .eventsOf("turn_item.updated")
          .some((e) => e.turnItem.type === "user_input_request"),
      );
      assert.equal(terminal.status, "completed");
      assert.isAtLeast(omp.controller().cancels(), 1);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("keeps the approval gate as a user question outside plan mode", () =>
    Effect.gen(function* () {
      const omp = yield* open({ runtime: yield* planGateRuntime("ask") });
      const turn = yield* omp.thread.startTurn("do it");
      const request = yield* omp.harness.awaitEventOf(
        "turn_item.updated",
        (event) => event.turnItem.type === "user_input_request",
        "the plan approval question",
      );
      if (request.turnItem.type !== "user_input_request") {
        return yield* Effect.die("Expected the plan approval question");
      }
      assert.deepEqual(
        request.turnItem.questions.map((question) =>
          question.options.map((option) => option.label),
        ),
        [["Approve and execute", "Refine plan"]],
      );
      yield* turn.respond({
        requestId: request.turnItem.requestId,
        answers: { value: "Approve and execute" },
      });
      assert.equal((yield* turn.awaitTerminal()).status, "completed");
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("ends a user-stopped plan run as interrupted", () =>
    Effect.gen(function* () {
      const omp = yield* open({
        interactionMode: "plan",
        runtime: yield* planGateRuntime("stall"),
      });
      const turn = yield* omp.thread.startTurn("plan it");
      yield* turn.awaitStarted();
      yield* turn.interrupt();
      assert.equal((yield* turn.awaitTerminal()).status, "interrupted");
    }).pipe(Effect.provide(layerTest)),
  );
});

describe("omp session steering", () => {
  it.effect("steers through _session/steering because the flavor opts in", () =>
    Effect.gen(function* () {
      const cancelled = yield* Deferred.make<void>();
      const omp = yield* open({
        runtime: {
          initializeResult: defaultAcpInitializeResult({
            protocolVersion: 2,
            _meta: { steering: { supported: true } },
          }),
          onCancel: () => Deferred.succeed(cancelled, undefined).pipe(Effect.asVoid),
          onPrompt: () =>
            Deferred.await(cancelled).pipe(Effect.as({ stopReason: "cancelled" as const })),
          onRequest: (method) =>
            Effect.succeed(method === "_session/steering" ? { outcome: "injected" } : {}),
        },
      });
      assert.isTrue(omp.harness.capabilities.turns.supportsActiveSteering);
      const turn = yield* omp.thread.startTurn("hello");
      yield* turn.awaitStarted();
      yield* turn.steer("steer me");
      assert.deepEqual(
        omp
          .controller()
          .requests()
          .filter((request) => request.method === "_session/steering")
          .map((request) => request.payload),
        [{ sessionId: SESSION_ID, prompt: [{ type: "text", text: "steer me" }] }],
      );
      yield* turn.interrupt();
      yield* turn.awaitTerminal();
    }).pipe(Effect.provide(layerTest)),
  );
});

describe("omp instruction settings", () => {
  const promptBlocks = (settings: Partial<OhMyPiSettings>) =>
    Effect.gen(function* () {
      const omp = yield* open({ settings, runtime: {} });
      yield* omp.thread.turn("Plain request.");
      return (omp.controller().prompts().at(0)?.prompt ?? []).flatMap((block) =>
        block.type === "text" ? [block.text] : [],
      );
    });

  it.effect("sends the request verbatim when every instruction kind is off", () =>
    Effect.gen(function* () {
      assert.deepEqual(
        yield* promptBlocks({
          instructionInteractionMode: false,
          instructionT3Tools: false,
          instructionRuntimeInfo: false,
          instructionPullRequestLinking: false,
        }),
        ["Plain request."],
      );
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("sends only runtime info when the other instruction kinds are off", () =>
    Effect.gen(function* () {
      const blocks = yield* promptBlocks({
        instructionInteractionMode: false,
        instructionT3Tools: false,
        instructionRuntimeInfo: true,
        instructionPullRequestLinking: false,
      });
      assert.equal(blocks[0], "Plain request.");
      assert.equal(blocks.length, 2);
      assert.isTrue((blocks[1] ?? "").startsWith("<runtime_info>"));
    }).pipe(Effect.provide(layerTest)),
  );
});

describe("omp subagents", () => {
  it.effect("projects a task tool call as a running subagent with its progress", () =>
    Effect.gen(function* () {
      const cancelled = yield* Deferred.make<void>();
      const omp = yield* open({
        runtime: {
          onCancel: () => Deferred.succeed(cancelled, undefined).pipe(Effect.asVoid),
          onPrompt: (_payload, _options, ctrl) =>
            Effect.gen(function* () {
              yield* ctrl.emitSessionUpdate({
                sessionUpdate: "tool_call_update",
                toolCallId: "task-1",
                title: "Task",
                kind: "other",
                status: "in_progress",
                rawInput: { task: "do it", solutionSpace: "one fix", name: "Fixer", agent: "task" },
              } as EffectAcpSchema.SessionUpdate);
              yield* Deferred.await(cancelled);
              return { stopReason: "cancelled" as const };
            }),
        },
      });
      const turn = yield* omp.thread.startTurn("delegate");
      const update = yield* omp.harness.awaitEventOf("subagent.updated", () => true);
      assert.equal(update.subagent.status, "running");
      assert.equal(update.subagent.prompt, "do it");
      yield* turn.interrupt();
      yield* turn.awaitTerminal();
    }).pipe(Effect.provide(layerTest)),
  );
});
