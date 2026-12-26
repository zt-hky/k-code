import { ProviderOptionSelection } from "@t3tools/contracts/model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import * as Schema from "effect/Schema";

import { readAccountOption, withAccountOption, withoutAccountOption } from "./sessionPin.ts";

/** The options last set for each model, by provider instance and model slug. */
export const ModelOptionMemory = Schema.Record(
  Schema.String,
  Schema.Record(Schema.String, Schema.Array(ProviderOptionSelection)),
);
export type ModelOptionMemory = typeof ModelOptionMemory.Type;

export function rememberModelOptions(
  memory: ModelOptionMemory,
  { instanceId, model, options }: ModelSelection,
): ModelOptionMemory {
  const remembered = withoutAccountOption(options);
  if (!remembered?.length) return memory;
  return { ...memory, [instanceId]: { ...memory[instanceId], [model]: remembered } };
}

export function withRememberedModelOptions<T extends ModelSelection>(
  memory: ModelOptionMemory,
  selection: T,
): T {
  const remembered = memory[selection.instanceId]?.[selection.model];
  if (
    remembered === undefined ||
    JSON.stringify(remembered) === JSON.stringify(selection.options ?? [])
  ) {
    return selection;
  }
  // The account belongs to the thread, so restoring remembered traits keeps it.
  const account = readAccountOption(selection.options);
  return { ...selection, options: withAccountOption(remembered, account) };
}

/** Picking the thread's own model again without options keeps the ones stored on the thread. */
export function withStoredModelOptions(
  selection: ModelSelection,
  stored: ModelSelection,
): ModelSelection {
  return !selection.options?.length &&
    selection.instanceId === stored.instanceId &&
    selection.model === stored.model
    ? stored
    : selection;
}
