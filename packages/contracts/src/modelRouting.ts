import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";
import { ProviderInstanceId } from "./providerInstance.ts";

export const TASK_KINDS = ["quick", "coding", "hard", "writing"] as const;
export const TaskKind = Schema.Literals(TASK_KINDS);
export type TaskKind = typeof TaskKind.Type;

/** A `null` setting means Auto is off. A kind without a model uses `fallback`. */
export const ModelRoutingSettings = Schema.Struct({
  fallback: ModelSelection,
  quick: Schema.optionalKey(ModelSelection),
  coding: Schema.optionalKey(ModelSelection),
  hard: Schema.optionalKey(ModelSelection),
  writing: Schema.optionalKey(ModelSelection),
});
export type ModelRoutingSettings = typeof ModelRoutingSettings.Type;

/**
 * What a client sends in `message.dispatch` or a thread launch to let the server choose.
 * The server replaces it before anything is stored; no provider instance has this id.
 */
export const AUTO_MODEL_SELECTION: ModelSelection = {
  instanceId: ProviderInstanceId.make("auto"),
  model: "auto",
};

export const isAutoModelSelection = (selection: ModelSelection | null | undefined): boolean =>
  selection?.instanceId === AUTO_MODEL_SELECTION.instanceId;

/** How Auto picked the model of a sent message. No `kind`: the fallback or thread model. */
export const AutoRoute = Schema.Struct({
  kind: Schema.optionalKey(TaskKind),
  instanceId: ProviderInstanceId,
  model: TrimmedNonEmptyString,
});
export type AutoRoute = typeof AutoRoute.Type;
