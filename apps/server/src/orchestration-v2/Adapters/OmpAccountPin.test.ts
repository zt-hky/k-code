import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { ProviderSessionId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { OMP_ACCOUNT_AUTOMATIC, OMP_ACCOUNT_OPTION_ID } from "@t3tools/contracts/ompControl";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { layerFromHost as acpRegistryLayer } from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { OhMyPiSettings } from "@t3tools/provider-ohmypi/settings";
import { makeOhMyPiAdapter } from "@t3tools/provider-ohmypi/testing";
import * as TestProviderHost from "@t3tools/provider-testing/TestProviderHost";
import { resolveSelfInvocation } from "@t3tools/shared/nodeRuntime";
import * as DateTime from "effect/DateTime";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as DocumentText from "../../provider/DocumentText.ts";
import {
  type AcpReplayTranscript,
  decodeAcpReplayTranscript,
  makeAcpReplayRuntime,
  makeTurnInput,
} from "./AcpAdapter.testkit.ts";

const OMP_SETTINGS = Schema.decodeSync(OhMyPiSettings)({});
const layerTest = Layer.mergeAll(
  DocumentText.layer,
  IdAllocator.layer,
  McpProviderSessions.layer,
  acpRegistryLayer,
).pipe(
  Layer.provideMerge(TestProviderHost.layer()),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, FetchHttpClient.layer)),
);

const SESSION_ID = "omp-pin-session";
const instanceId = ProviderInstanceId.make("omp-pin");
const MODEL = "anthropic/claude-sonnet";

const withAccount = (account: string | undefined, model = MODEL): ModelSelection => ({
  instanceId,
  model,
  ...(account === undefined ? {} : { options: [{ id: OMP_ACCOUNT_OPTION_ID, value: account }] }),
});

const outboundPrompt = (text: string) => ({
  type: "expect_outbound" as const,
  frame: {
    kind: "request" as const,
    method: "session/prompt",
    params: { sessionId: SESSION_ID, prompt: [{ type: "text", text }] },
  },
});
const promptDone = {
  type: "emit_inbound" as const,
  frame: {
    kind: "response" as const,
    method: "session/prompt",
    result: { stopReason: "end_turn" },
  },
};
const reply = (text: string) => ({
  type: "emit_inbound" as const,
  frame: {
    kind: "notification" as const,
    method: "session/update",
    params: {
      sessionId: SESSION_ID,
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } },
    },
  },
});
/** omp's `/session pin` reply, then the end of that command's prompt. */
const pinExchange = (command: string, answer: string) => [
  outboundPrompt(command),
  reply(answer),
  promptDone,
];
/** A real user prompt: its text carries T3's own framing, so only its presence is checked. */
const userExchange = [
  {
    type: "expect_outbound" as const,
    frame: { kind: "request" as const, method: "session/prompt", params: "<any>" },
  },
  promptDone,
];

const PINNED = (email: string) => `Pinned ${email} to this session for Anthropic.`;

/** Opens a session with `open`, runs one turn per selection, and reports what each turn did. */
const runScenario = (
  name: string,
  input: {
    readonly open: ModelSelection;
    readonly turns: ReadonlyArray<ModelSelection>;
    readonly exchanges: AcpReplayTranscript["entries"];
  },
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-omp-pin-" });
    const driver = ProviderDriverKind.make("ohMyPi");
    const transcript = yield* decodeAcpReplayTranscript(
      {
        provider: driver,
        protocol: "acp.ndjson-jsonrpc",
        version: "1",
        scenario: name,
        entries: [
          {
            type: "expect_outbound",
            frame: { kind: "request", method: "initialize", params: "<any>" },
          },
          {
            type: "emit_inbound",
            frame: {
              kind: "response",
              method: "initialize",
              result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] },
            },
          },
          {
            type: "expect_outbound",
            frame: { kind: "request", method: "session/new", params: "<any>" },
          },
          {
            type: "emit_inbound",
            frame: { kind: "response", method: "session/new", result: { sessionId: SESSION_ID } },
          },
          ...input.exchanges,
        ],
      },
      driver,
      { retargetProvider: true },
    );
    const adapter = yield* makeOhMyPiAdapter({
      instanceId,
      selfInvocation: yield* resolveSelfInvocation(),
      settings: OMP_SETTINGS,
      environment: {},
      makeRuntime: makeAcpReplayRuntime({
        transcript,
        statusPath: path.join(directory, "status.json"),
        fileSystem,
        scriptPath: yield* path.fromFileUrl(
          new URL("../../../scripts/acp-replay-agent.ts", import.meta.url),
        ),
        childProcessSpawner: yield* ChildProcessSpawner.ChildProcessSpawner,
      }),
    });
    const threadId = ThreadId.make(`omp-${name}-thread`);
    const runtimePolicy = ProviderAdapter.ProviderAdapterRuntimePolicy.make({
      runtimeMode: "full-access",
      interactionMode: "default",
      cwd: directory,
    });
    const runtime = yield* adapter.openSession({
      threadId,
      modelSelection: input.open,
      runtimePolicy,
      providerSessionId: ProviderSessionId.make(`omp-${name}-session`),
    });
    const events = yield* Queue.unbounded<ProviderAdapter.ProviderAdapterEvent>();
    yield* runtime.events.pipe(
      Stream.runForEach((event) => Queue.offer(events, event)),
      Effect.forkScoped,
    );
    const providerThread = yield* runtime.ensureThread({
      threadId,
      modelSelection: input.open,
      runtimePolicy,
    });
    const results: Array<{ readonly status: string | undefined; readonly text: string }> = [];
    for (const [index, modelSelection] of input.turns.entries()) {
      yield* runtime.startTurn(
        makeTurnInput({
          threadId,
          providerThread,
          instanceId,
          runtimePolicy,
          modelSelection,
          ordinal: index + 1,
          now: yield* DateTime.now,
        }),
      );
      let status: string | undefined;
      let text = "";
      while (status === undefined) {
        const event = yield* Queue.take(events).pipe(Effect.timeoutOption("3 seconds"));
        if (event._tag === "None") break;
        text += JSON.stringify(event.value);
        if (event.value.type === "turn.terminal") status = event.value.status;
      }
      results.push({ status, text });
    }
    return results;
  }).pipe(Effect.provide(layerTest), Effect.scoped);

describe("omp account choice", () => {
  it.live("pins a draft's account before the first prompt and keeps it out of the transcript", () =>
    Effect.gen(function* () {
      const [first] = yield* runScenario("draft", {
        open: withAccount("a@x.com"),
        turns: [withAccount("a@x.com")],
        exchanges: [...pinExchange("/session pin a@x.com", PINNED("a@x.com")), ...userExchange],
      });
      assert.equal(first?.status, "completed");
      assert.notInclude(first?.text ?? "", "Pinned a@x.com");
    }),
  );

  it.live("sends no pin traffic while the choice is unchanged, and re-pins when it changes", () =>
    Effect.gen(function* () {
      const results = yield* runScenario("change", {
        open: withAccount("a@x.com"),
        turns: [withAccount("a@x.com"), withAccount("a@x.com"), withAccount("b@x.com")],
        exchanges: [
          ...pinExchange("/session pin a@x.com", PINNED("a@x.com")),
          ...userExchange,
          ...userExchange,
          ...pinExchange("/session pin b@x.com", PINNED("b@x.com")),
          ...userExchange,
        ],
      });
      assert.deepEqual(
        results.map((result) => result.status),
        ["completed", "completed", "completed"],
      );
    }),
  );

  it.live("unpins when the thread goes back to Automatic", () =>
    Effect.gen(function* () {
      const results = yield* runScenario("automatic", {
        open: withAccount("a@x.com"),
        turns: [withAccount("a@x.com"), withAccount(OMP_ACCOUNT_AUTOMATIC)],
        exchanges: [
          ...pinExchange("/session pin a@x.com", PINNED("a@x.com")),
          ...userExchange,
          ...pinExchange(
            "/session unpin",
            "Unpinned a@x.com; Anthropic account selection is automatic again.",
          ),
          ...userExchange,
        ],
      });
      assert.deepEqual(
        results.map((result) => result.status),
        ["completed", "completed"],
      );
    }),
  );

  it.live("sends nothing for Automatic on a session that was never pinned", () =>
    Effect.gen(function* () {
      const [first] = yield* runScenario("never-pinned", {
        open: withAccount(OMP_ACCOUNT_AUTOMATIC),
        turns: [withAccount(OMP_ACCOUNT_AUTOMATIC)],
        exchanges: [...userExchange],
      });
      assert.equal(first?.status, "completed");
    }),
  );

  it.live("ignores an account for a model with no upstream login", () =>
    Effect.gen(function* () {
      const [first] = yield* runScenario("no-upstream", {
        open: withAccount("a@x.com", "default"),
        turns: [withAccount("a@x.com", "default")],
        exchanges: [...userExchange],
      });
      assert.equal(first?.status, "completed");
    }),
  );

  it.live("fails the turn with omp's reason when the account cannot be pinned", () =>
    Effect.gen(function* () {
      const exit = yield* runScenario("rejected", {
        open: withAccount(undefined),
        turns: [withAccount("gone@x.com")],
        exchanges: [
          ...pinExchange("/session pin gone@x.com", 'No Anthropic account matches "gone@x.com".'),
        ],
      }).pipe(Effect.exit);
      assert.isTrue(exit._tag === "Failure" || exit.value[0]?.status === "failed");
      assert.include(JSON.stringify(exit), "No Anthropic account matches");
    }),
  );
});
