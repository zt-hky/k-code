import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { CommandId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { TextGenerationError } from "@t3tools/contracts/git";
import { AUTO_MODEL_SELECTION } from "@t3tools/contracts/modelRouting";
import type { OrchestrationV2Command } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import * as ModelRouter from "./ModelRouter.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";

const claude = ProviderInstanceId.make("claudeAgent");
const codex = ProviderInstanceId.make("codex");
const haiku = { instanceId: claude, model: "haiku" };
const sonnet = { instanceId: claude, model: "sonnet" };
const opus = { instanceId: codex, model: "opus" };

const provider = (instanceId: ProviderInstanceId) =>
  ({
    instanceId,
    enabled: true,
    installed: true,
    status: "ready",
    auth: { status: "authenticated" },
    models: [],
  }) as unknown as ServerProvider;

interface Fixture {
  /** What the sorting model answers, or how it fails. */
  readonly answer: string | "fails" | "hangs";
  readonly thread?: { readonly latestRunId: string | null; readonly activeRunId?: string };
}

const layerRouter = ({ answer, thread = { latestRunId: null } }: Fixture) =>
  Layer.mergeAll(
    NodeServices.layer,
    ServerSettings.layerTest({
      modelRouting: { fallback: sonnet, quick: haiku, hard: opus },
    }),
    Layer.succeed(ProviderRegistry.ProviderRegistry, {
      getProviders: Effect.succeed([provider(claude), provider(codex)]),
    } as unknown as ProviderRegistry.ProviderRegistry["Service"]),
    Layer.succeed(TextGeneration.TextGeneration, {
      generateTranscriptionPostProcessing: () =>
        answer === "hangs"
          ? Effect.never
          : answer === "fails"
            ? Effect.fail(
                new TextGenerationError({
                  operation: "generateTranscriptionPostProcessing",
                  detail: "offline",
                }),
              )
            : Effect.succeed({ transcription: answer }),
    } as unknown as TextGeneration.TextGeneration["Service"]),
    Layer.succeed(ThreadManagement.ThreadManagementService, {
      hasReceipt: () => Effect.succeed(false),
      getThreadShell: () =>
        Effect.succeed({
          projectId: "project",
          title: "Thread",
          providerInstanceId: claude,
          modelSelection: sonnet,
          activeRunId: null,
          ...thread,
        } as never),
    } as unknown as ThreadManagement.ThreadManagementService["Service"]),
  );

const send = (
  dispatchMode: "start_immediately" | "queue_after_active" = "start_immediately",
): OrchestrationV2Command => ({
  type: "message.dispatch",
  commandId: CommandId.make("command"),
  threadId: ThreadId.make("thread"),
  messageId: MessageId.make("message"),
  createdBy: "user",
  creationSource: "web",
  text: "Why does this deadlock?",
  attachments: [],
  modelSelection: AUTO_MODEL_SELECTION,
  dispatchMode: { type: dispatchMode },
});

const routed = (fixture: Fixture, command = send()) =>
  ModelRouter.routeCommand(command).pipe(
    Effect.map((result: OrchestrationV2Command) =>
      result.type === "message.dispatch"
        ? { model: result.modelSelection, route: result.context?.autoRoute }
        : null,
    ),
    Effect.provide(layerRouter(fixture)),
  );

describe("ModelRouter", () => {
  it.effect("sends each kind of task to its model", () =>
    Effect.gen(function* () {
      expect(yield* routed({ answer: "Quick." })).toEqual({
        model: haiku,
        route: { kind: "quick", ...haiku },
      });
      expect(yield* routed({ answer: "hard" })).toEqual({
        model: opus,
        route: { kind: "hard", ...opus },
      });
      // A kind with no model of its own.
      expect((yield* routed({ answer: "writing" }))?.model).toEqual(sonnet);
    }),
  );

  it.effect("keeps a thread on its provider instance", () =>
    Effect.gen(function* () {
      const fixture = { answer: "hard", thread: { latestRunId: "run" } };
      expect(yield* routed(fixture)).toEqual({
        model: sonnet,
        route: { kind: "hard", ...sonnet },
      });
    }),
  );

  it.effect("uses the fallback when the answer is a doubt or the call fails", () =>
    Effect.gen(function* () {
      for (const answer of ["unsure", "quick or hard", "fails"]) {
        expect(yield* routed({ answer })).toEqual({ model: sonnet, route: sonnet });
      }
    }),
  );

  it.effect("uses the fallback when sorting times out", () =>
    Effect.gen(function* () {
      const fiber = yield* routed({ answer: "hangs" }).pipe(Effect.forkChild);
      yield* TestClock.adjust("8 seconds");
      expect(yield* Fiber.join(fiber)).toEqual({ model: sonnet, route: sonnet });
    }),
  );

  it.effect("leaves a running turn on its model unless the message queues", () =>
    Effect.gen(function* () {
      const fixture = { answer: "quick", thread: { latestRunId: "run", activeRunId: "run" } };
      // No kind: nothing was sorted, but the message still says it was sent with Auto.
      expect(yield* routed(fixture)).toEqual({ model: undefined, route: sonnet });
      expect((yield* routed(fixture, send("queue_after_active")))?.model).toEqual(haiku);
    }),
  );
});
