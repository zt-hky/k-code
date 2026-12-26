import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { msg, useMessages } from "gt-react";

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { UsageLimitSourceSnapshots } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { collectProviderUsageLimits, hasProviderUsageLimits } from "@t3tools/shared/usageLimits";
import { useState } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { serverEnvironment } from "../../state/server";
import { toastManager } from "../ui/toast";
import { usageLimitsBannerItem } from "./ComposerUsageLimits";
import { isPinnableAccount, modelUpstreamProvider } from "@t3tools/client-runtime/sessionPin";

const noLiveProvidersAtom = Atom.make<ReadonlyArray<ServerProvider> | null>(null);

/** Keep opened data live. Retain hidden panels during reconnect; clear when quota-spending work resumes. */
export function useUsageLimitsPanel(input: {
  readonly environmentId: EnvironmentId;
  readonly providerEnvironmentId: EnvironmentId | undefined;
  readonly threadKey: string;
  readonly panelKey: string | null;
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly providerDriver: ServerProvider["driver"] | null;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
  /** Current model slug (`<upstream>/<model>`); selects which hub accounts are pinnable. */
  readonly modelSlug: string | null;
  /** The email or account id the thread uses now, if it chose one. */
  readonly chosenAccount: string | undefined;
  readonly onChooseAccount: (selector: string) => void;
}) {
  const {
    environmentId,
    providerEnvironmentId,
    threadKey,
    panelKey,
    providerInstanceId,
    model,
    providerDriver,
    providers,
    sources,
    modelSlug,
    chosenAccount,
    onChooseAccount,
  } = input;
  const upstream = modelUpstreamProvider(modelSlug);
  const messages = useMessages();
  const [panel, setPanel] = useState<{
    readonly key: string;
    readonly threadKey: string;
    readonly now: number;
    readonly pinnableOnly: boolean;
  } | null>(null);
  if (panel !== null && panelKey !== null && panel.key !== panelKey) {
    setPanel(null);
  }
  const activePanel =
    panel !== null && panelKey !== null && panel.key === panelKey && providerInstanceId !== null
      ? panel
      : null;
  // `providers` ignores checkedAt; read the raw timestamps only while the panel is open.
  const liveProvidersAtom =
    providerEnvironmentId === undefined
      ? null
      : serverEnvironment.providersValueAtom(providerEnvironmentId);
  const liveProviders =
    useAtomValue(
      activePanel !== null && liveProvidersAtom !== null ? liveProvidersAtom : noLiveProvidersAtom,
    ) ?? providers;
  const fullReport =
    activePanel !== null && providerInstanceId !== null
      ? collectProviderUsageLimits(
          providerInstanceId,
          liveProviders,
          sources,
          activePanel.now,
          model,
        )
      : null;
  const pinnableAccounts = fullReport?.accounts.filter((account) =>
    isPinnableAccount(account, upstream),
  );
  const report =
    fullReport !== null && panel?.pinnableOnly && pinnableAccounts && pinnableAccounts.length > 0
      ? { ...fullReport, accounts: pinnableAccounts }
      : fullReport;
  const banner =
    report !== null && activePanel !== null
      ? // A fresh id per opening: the stack keeps the last dismissed id as "exiting".
        usageLimitsBannerItem(
          `usage-limits:${activePanel.key}:${activePanel.now}`,
          report,
          environmentId,
          () => setPanel(null),
          {
            upstream,
            selected: chosenAccount,
            onChoose: (selector) => {
              setPanel(null);
              onChooseAccount(selector);
            },
          },
          messages,
        )
      : null;
  // Intercept /usage-limits only when Limits has selected-provider data.
  const offered =
    providerDriver !== null &&
    providerInstanceId !== null &&
    hasProviderUsageLimits(
      { driver: providerDriver, instanceId: providerInstanceId },
      providers,
      sources,
    );

  // Bare `/session pin` is intercepted only when this provider reports pinnable hub accounts.
  const sessionPinOffered =
    offered &&
    upstream !== null &&
    providers.some(
      (provider) =>
        provider.instanceId === providerInstanceId &&
        provider.usageLimitAccounts?.some((account) => account.nativeProvider === upstream),
    );

  const open = useStableCallback((options?: { readonly pinnableOnly?: boolean }) => {
    const now = Date.now();
    const live =
      (liveProvidersAtom === null ? null : appAtomRegistry.get(liveProvidersAtom)) ?? providers;
    const nextReport =
      providerInstanceId !== null && panelKey !== null
        ? collectProviderUsageLimits(providerInstanceId, live, sources, now, model)
        : null;
    if (nextReport && panelKey !== null) {
      setPanel({ key: panelKey, threadKey, now, pinnableOnly: options?.pinnableOnly === true });
      return true;
    }
    setPanel(null);
    toastManager.add({
      type: "info",
      title: messages(msg("Usage limits are unavailable for this provider")),
    });
    return false;
  });
  // Async responses may clear only their originating thread's panel.
  const clearFor = useStableCallback((originThreadKey: string) =>
    setPanel((current) =>
      current !== null && current.threadKey === originThreadKey ? null : current,
    ),
  );

  return { banner, offered, sessionPinOffered, open, clearFor };
}
