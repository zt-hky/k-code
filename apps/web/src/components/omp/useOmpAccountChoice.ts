import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { OMP_ACCOUNT_AUTOMATIC } from "@t3tools/contracts/ompControl";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  carryAccountOption,
  readAccountSelector,
  withAccountOption,
} from "@t3tools/client-runtime/sessionPin";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react";
import { useState } from "react";

import {
  useComposerDraftModelState,
  useComposerDraftStore,
  type ComposerThreadTarget,
} from "../../composerDraftStore";
import { draftModelSelectionApplies, threadHasStarted } from "../../lib/chatThreadActions";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { environmentThreadShells } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useApplyThreadModelPick } from "../chat/useApplyThreadModelPick";
import { toastManager } from "../ui/toast";

const NO_THREAD_SHELL = Atom.make(null);

/**
 * A thread's Oh My Pi account choice. It lives in the composer's model selection, so a draft and
 * an existing thread take it the same way and it applies to the thread's next turn. Choosing an
 * account reads that account's limits again, which the thread's usage shows right away from what
 * is already known.
 */
export function useOmpAccountChoice(input: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId | null;
  readonly composerDraftTarget: ComposerThreadTarget;
  readonly threadRef: ScopedThreadRef | null;
  /** The model the composer shows. A draft nobody picked a model on has no stored selection. */
  readonly model: string | null;
}) {
  const { environmentId, instanceId, composerDraftTarget, threadRef } = input;
  const provider = (
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS
  ).find((entry) => entry.instanceId === instanceId);
  const draftState = useComposerDraftModelState(composerDraftTarget);
  const thread = useAtomValue(
    threadRef === null ? NO_THREAD_SHELL : environmentThreadShells.threadShellAtom(threadRef),
  );
  const setProviderModelOptions = useComposerDraftStore((store) => store.setProviderModelOptions);
  const applyThreadModelPick = useApplyThreadModelPick();
  const refreshUsage = useAtomCommand(serverEnvironment.refreshOmpUsage, { reportFailure: false });
  const recheckAccounts = useAtomCommand(serverEnvironment.recheckOmpAccounts, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const gt = useGT();

  const stored =
    instanceId !== null && thread?.modelSelection.instanceId === instanceId
      ? thread.modelSelection
      : undefined;
  const draftSelection =
    instanceId !== null && draftModelSelectionApplies(draftState, threadHasStarted(thread))
      ? draftState.modelSelectionByProvider[instanceId]
      : undefined;
  const selection: ModelSelection | null = draftSelection
    ? carryAccountOption(stored, draftSelection)
    : (stored ?? (instanceId !== null && input.model ? { instanceId, model: input.model } : null));
  const selector = readAccountSelector(selection?.options);

  const choose = async (value: string) => {
    if (selection === null || provider === undefined || instanceId === null) return;
    if (value === (selector ?? OMP_ACCOUNT_AUTOMATIC)) return;
    setProviderModelOptions(
      composerDraftTarget,
      provider.driver,
      withAccountOption(selection.options, value),
      { instanceId, model: selection.model },
    );
    void applyThreadModelPick(composerDraftTarget);
    if (value === OMP_ACCOUNT_AUTOMATIC) return;
    setBusy(true);
    await refreshUsage({ environmentId, input: { instanceId } });
    setBusy(false);
  };

  const check = async (credentialId?: number) => {
    if (instanceId === null) return;
    setBusy(true);
    const result = await recheckAccounts({
      environmentId,
      input: { instanceId, ...(credentialId === undefined ? {} : { credentialId }) },
    });
    setBusy(false);
    toastManager.add(
      result._tag === "Success"
        ? result.value.recovered.length > 0
          ? { type: "success", title: gt`Account available again` }
          : { type: "info", title: gt`Still unavailable` }
        : { type: "error", title: gt`Could not check the accounts` },
    );
  };

  return {
    provider,
    accounts: provider?.usageLimitAccounts ?? [],
    selection,
    selector,
    busy,
    choose,
    check,
  };
}
