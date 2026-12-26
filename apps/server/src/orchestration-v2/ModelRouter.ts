import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  type AutoRoute,
  isAutoModelSelection,
  type ModelRoutingSettings,
  TASK_KINDS,
  type TaskKind,
} from "@t3tools/contracts/modelRouting";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationV2Command } from "@t3tools/contracts/orchestrationV2";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import { resolveProjectProviderInstanceEnabled } from "@t3tools/contracts/settings";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { exhaustedUsageWindow } from "@t3tools/shared/usageLimits";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import type * as ThreadLaunch from "./ThreadLaunchService.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";

/** A send waits this long for the kind of task before it goes to the fallback model. */
const CLASSIFY_TIMEOUT = "8 seconds";
const CLASSIFY_MAX_CHARS = 4_000;

const classificationPrompt = (request: string, title: string | undefined) =>
  `Sort the request below into one kind of task, so it can be sent to a fitting model. Judge the reasoning it needs, not the length of the reply. Do not carry out or answer the request.

Kinds:
quick: a quick question, or a small mechanical change such as a rename, typo or formatting
coding: everyday coding, such as a clear feature, a test, a fix with a known cause, or explaining code
hard: a hard problem, such as a bug with an unknown cause, design, security, concurrency or a data migration
writing: prose, such as documentation, messages, summaries or translation

Answer with exactly one word: quick, coding, hard, writing or unsure. Answer unsure when in doubt, or when the request only refers to earlier work you cannot see.
Put that word in "transcription".
${title === undefined ? "" : `\n<thread_title>\n${title}\n</thread_title>\n`}
<request>
${request.slice(0, CLASSIFY_MAX_CHARS)}
</request>`;

/** The kind the model named; anything but a kind's exact word is doubt. */
const parseTaskKind = (answer: string): TaskKind | undefined => {
  const word = answer
    .trim()
    .toLowerCase()
    .replace(/[."'`]/g, "");
  return TASK_KINDS.find((kind) => kind === word);
};

const canRun = (provider: ServerProvider | undefined, model: string, now: number) =>
  provider !== undefined &&
  provider.enabled &&
  provider.installed &&
  isProviderAvailable(provider) &&
  provider.auth.status !== "unauthenticated" &&
  provider.status !== "error" &&
  !exhaustedUsageWindow(provider, now, model);

/**
 * The kind's model, else the fallback, else the thread's own model. A new thread has none, so it
 * takes the fallback and reports its provider's error.
 */
function chooseModel(input: {
  readonly routing: ModelRoutingSettings;
  readonly kind: TaskKind | undefined;
  readonly threadSelection: ModelSelection | undefined;
  readonly isUsable: (selection: ModelSelection) => boolean;
}): ModelSelection {
  const preferred = input.kind === undefined ? undefined : input.routing[input.kind];
  if (preferred !== undefined && input.isUsable(preferred)) return preferred;
  if (input.isUsable(input.routing.fallback)) return input.routing.fallback;
  return input.threadSelection ?? input.routing.fallback;
}

const resolveAuto = Effect.fn("ModelRouter.resolve")(function* (input: {
  readonly projectId: ProjectId;
  readonly text: string;
  readonly title?: string | undefined;
  /** Set on a thread that already ran: its provider instance, since changing it is a handoff. */
  readonly lockedInstanceId?: ProviderInstanceId | undefined;
  readonly threadSelection?: ModelSelection | undefined;
  /** A resent command replays its receipt, so it is not worth sorting again. */
  readonly replay: boolean;
}) {
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  // Settings were loaded at startup; a failed read is a defect, not an answer the sender can use.
  const allSettings = yield* serverSettings.getSettings.pipe(Effect.orDie);
  const settings = resolveProjectSettings(allSettings, input.projectId).settings;
  const routing = settings.modelRouting;
  if (routing === null) return { settings, route: undefined };

  const providers = yield* (yield* ProviderRegistry.ProviderRegistry).getProviders;
  const now = DateTime.toEpochMillis(yield* DateTime.now);
  const isUsable = (selection: ModelSelection) =>
    (input.lockedInstanceId === undefined || selection.instanceId === input.lockedInstanceId) &&
    resolveProjectProviderInstanceEnabled(allSettings, input.projectId, selection.instanceId) &&
    canRun(
      providers.find((provider) => provider.instanceId === selection.instanceId),
      selection.model,
      now,
    );

  let kind: TaskKind | undefined;
  const text = input.text.trim();
  // With no kind's model usable, the answer could not change the choice.
  const sortable = TASK_KINDS.some((candidate) => {
    const selection = routing[candidate];
    return selection !== undefined && isUsable(selection);
  });
  if (!input.replay && text.length > 0 && sortable) {
    const textGeneration = yield* TextGeneration.TextGeneration;
    const fileSystem = yield* FileSystem.FileSystem;
    kind = yield* Effect.gen(function* () {
      // Providers run in a working directory; sorting must not read a checkout.
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-auto-model-" });
      // The one text generation operation that takes a free prompt and returns one string; a new
      // one would need every provider adapter.
      const generated = yield* textGeneration.generateTranscriptionPostProcessing({
        cwd,
        prompt: classificationPrompt(text, input.title),
        modelSelection: settings.textGenerationModelSelection,
      });
      return parseTaskKind(generated.transcription);
    }).pipe(
      Effect.scoped,
      Effect.timeout(CLASSIFY_TIMEOUT),
      Effect.catch((cause) =>
        Effect.logWarning("Auto could not sort a message; using the fallback model", cause).pipe(
          Effect.as(undefined),
        ),
      ),
    );
  }

  const selection = chooseModel({
    routing,
    kind,
    threadSelection: input.threadSelection,
    isUsable,
  });
  const route: AutoRoute = {
    ...(kind === undefined ? {} : { kind }),
    instanceId: selection.instanceId,
    model: selection.model,
  };
  return { settings, route, selection };
});

/** Replaces Auto in a sent message with the model that answers it. Other commands pass through. */
export const routeCommand = Effect.fn("ModelRouter.routeCommand")(function* (
  command: OrchestrationV2Command,
) {
  if (command.type !== "message.dispatch" || !isAutoModelSelection(command.modelSelection)) {
    return command;
  }
  const { modelSelection: _auto, ...rest } = command;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const thread = yield* threads.getThreadShell(command.threadId);
  // Dispatch reports a missing thread.
  if (thread === null) return rest;
  const routed = (autoRoute: AutoRoute) => ({
    ...rest,
    context: { version: 1 as const, records: [], ...command.context, autoRoute },
  });
  // A message that may steer a running turn keeps its model, and still says it was sent with Auto.
  if (thread.activeRunId !== null && command.dispatchMode.type !== "queue_after_active") {
    const serverSettings = yield* ServerSettings.ServerSettingsService;
    const allSettings = yield* serverSettings.getSettings.pipe(Effect.orDie);
    if (resolveProjectSettings(allSettings, thread.projectId).settings.modelRouting === null) {
      return rest;
    }
    const { instanceId, model } = thread.modelSelection;
    return routed({ instanceId, model });
  }
  const resolved = yield* resolveAuto({
    projectId: thread.projectId,
    text: command.text,
    title: thread.latestRunId === null ? undefined : thread.title,
    lockedInstanceId: thread.latestRunId === null ? undefined : thread.providerInstanceId,
    threadSelection: thread.modelSelection,
    replay: yield* threads.hasReceipt(command.commandId),
  });
  if (resolved.route === undefined) return rest;
  return { ...routed(resolved.route), modelSelection: resolved.selection };
});

/** `routeCommand` for a launch, which starts a thread on whichever provider Auto picks. */
export const routeLaunch = Effect.fn("ModelRouter.routeLaunch")(function* (
  input: ThreadLaunch.ThreadLaunchInput,
) {
  if (!isAutoModelSelection(input.modelSelection)) return input;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const message = input.initialMessage;
  const resolved = yield* resolveAuto({
    projectId: input.projectId,
    text: message?.text ?? "",
    replay: yield* threads.hasReceipt(input.commandId),
  });
  if (resolved.route === undefined) {
    // Auto was turned off after the client offered it.
    return {
      ...input,
      modelSelection:
        resolved.settings.defaultModelSelection ?? resolved.settings.textGenerationModelSelection,
    };
  }
  return {
    ...input,
    modelSelection: resolved.selection,
    ...(message === undefined
      ? {}
      : {
          initialMessage: {
            ...message,
            context: {
              version: 1 as const,
              records: [],
              ...message.context,
              autoRoute: resolved.route,
            },
          },
        }),
  };
});
