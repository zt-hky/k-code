import { useAtom, useAtomValue } from "@effect/atom-react";
import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageWindow,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { threadAccount } from "@t3tools/client-runtime/ompAccountRows";
import type { ThreadAccountChoice } from "@t3tools/client-runtime/sessionPin";
import {
  type LimitPace,
  type LimitPoolWindow,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { msg, part, plural, useGT, useMessages } from "gt-react";
import { ChevronRightIcon, SlidersHorizontalIcon } from "lucide-react";
import { useState, type ComponentProps, type ReactNode } from "react";

import {
  getClientSettings,
  updateClientSettings,
  useClientSettings,
  usePrimarySettings,
} from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuTrigger,
} from "../ui/menu";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "../ui/preview-card";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { AccountName, OmpAccountChooser } from "../omp/OmpAccountChooser";
import { UsageAccessDialog } from "../usage/UsageAccessDialog";
import { AccountChip } from "../usage/UsageLimitsPooled";
import { readUsagePagePreferences, saveUsagePagePreferences } from "../usage/usagePagePreferences";
import { formatContextWindowCompactionMessage } from "./compaction.logic";
import { ContextBreakdownBar, ContextBreakdownList } from "./ContextBreakdownView";
import { contextBreakdownExpandedAtom } from "../contextWindowDialogState";
import { deriveContextBreakdown } from "./contextBreakdown.logic";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import {
  nextPoolReset,
  poolSources,
  resolveThreadDetailsLimits,
  resolveThreadHttpQuotas,
  type ThreadDetailsLimits,
} from "./ThreadDetailsUsage.logic";

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

export interface ThreadDetailsUsageInput {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly sources: UsageLimitSourceSnapshots;
  readonly contextWindow: ContextWindowSnapshot | null;
  /** The selected model's upstream login and the account chosen or last used; picks the account of a multi-login harness. */
  readonly accountChoice?: ThreadAccountChoice;
  /** Where the thread's account choice is stored; set when the thread can change its account. */
  readonly accountChooser?: {
    readonly composerDraftTarget: ComponentProps<typeof OmpAccountChooser>["composerDraftTarget"];
    readonly threadRef: ComponentProps<typeof OmpAccountChooser>["threadRef"];
  };
}

export type UsageTone = "error" | "warning" | null;

function limitTone(left: number, ahead: boolean): UsageTone {
  if (left <= 10) return "error";
  if (left <= 20 || ahead) return "warning";
  return null;
}

function openUsageLimits() {
  saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
}

/** Whose limits the card shows, and which of them; one thin row per limit, like the rows below it. */
export function ThreadDetailsUsage({
  environmentId,
  providerInstanceId,
  model,
  sources,
  cwd,
  accountChoice,
  accountChooser,
}: Omit<ThreadDetailsUsageInput, "contextWindow"> & {
  readonly environmentId: EnvironmentId;
  readonly cwd: string | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const providers = resolveProvidersForCwd(
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS,
    cwd,
  );
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const hidden = useClientSettings((settings) => settings.threadDetailsHiddenLimits);
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);
  const quotas = resolveThreadHttpQuotas(providerInstanceId, sources);
  // A harness with several upstream logins (Oh My Pi) reports one account each. Only the limits of
  // the account this thread runs on are shown, never the first account's under no name.
  const accounts = provider?.usageLimitAccounts ?? [];
  const serving =
    accountChoice && accounts.length > 0
      ? threadAccount(accounts, accountChoice, model, now)
      : undefined;
  const resolved: ThreadDetailsLimits | null =
    accounts.length === 0 || provider?.usageLimits !== undefined
      ? resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now)
      : null;
  const shown: ThreadDetailsLimits | null = serving
    ? { kind: "instance", limits: serving.account.usageLimits }
    : resolved;
  if (!provider || (!shown && quotas.length === 0 && accounts.length === 0)) return null;

  const limits = shown?.kind === "instance" ? shown.limits : undefined;
  const notice = limits && limitsNotice(limits, m);
  const windows = shown?.kind === "pool" ? shown.windows : notice ? [] : (limits?.windows ?? []);
  const upstreamLabel = serving?.account.nativeProviderLabel;
  const rows = [
    ...windows.map((window) => ({
      key: `${provider.driver}:${window.id}`,
      // The account row already says whose limits these are: "Claude 5 Hour" reads "5 Hour".
      label:
        upstreamLabel && window.label.startsWith(`${upstreamLabel} `)
          ? window.label.slice(upstreamLabel.length + 1)
          : window.label,
      window,
      accountLabel: undefined,
    })),
    ...quotas.map(({ key, accountLabel, window }) => ({
      key,
      label: window.label,
      window,
      accountLabel,
    })),
  ];
  const pooled = shown?.kind === "pool" ? (shown.windows[0]?.columns.length ?? 0) : 0;
  const email = pooled > 1 ? undefined : provider.auth.email;

  return (
    <ThreadDetailsSection
      headingId="thread-details-usage-heading"
      title={gt`Usage limits`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
        <div className="group/account col-span-3 flex min-w-0 items-center">
          {accountChooser && providerInstanceId !== null && accounts.length > 0 ? (
            <OmpAccountChooser
              environmentId={environmentId}
              instanceId={providerInstanceId}
              composerDraftTarget={accountChooser.composerDraftTarget}
              threadRef={accountChooser.threadRef}
              model={model}
              serving={serving}
              className="flex-1"
            />
          ) : (
            <span className="flex h-6 min-w-0 flex-1 items-center gap-1.5 px-2.5">
              {email ? (
                <>
                  <AccountChip email={email} />
                  <AccountName value={email} className="text-foreground/80" />
                </>
              ) : (
                <>
                  <ProviderInstanceIcon
                    driverKind={provider.driver}
                    displayName={provider.displayName ?? provider.driver}
                    iconClassName="size-3.5"
                  />
                  <span className="truncate text-foreground/80">
                    {provider.displayName?.trim() ||
                      (providerClients.get(provider.driver)?.label ?? provider.driver)}
                  </span>
                </>
              )}
              {pooled > 1 ? (
                <span className="shrink-0 text-muted-foreground">
                  {m(
                    msg`${plural(
                      { count: pooled },
                      {
                        one: part`${{ count: pooled }} account`,
                        other: part`${{ count: pooled }} accounts`,
                      },
                    )}`,
                  )}
                </span>
              ) : null}
            </span>
          )}
          {rows.length > 0 ? <LimitsMenu rows={rows} hidden={hidden} /> : null}
        </div>
        {limits?.needsUsageAccess && providerInstanceId !== null ? (
          <UsageAccessRow
            environmentId={environmentId}
            instanceId={providerInstanceId}
            providers={providers}
          />
        ) : notice && quotas.length === 0 ? (
          <UsageRow
            label={gt({ context: "usage limits row label" })`Limits`}
            fill={null}
            tone={null}
            value={gt`Unavailable`}
            description={[notice]}
            tooltip={<span className="text-foreground">{notice}</span>}
            opensUsage
          />
        ) : null}
        {rows
          .filter(({ key }) => !hidden.includes(key))
          .map(({ key, label, window, accountLabel }) => (
            <LimitRow
              key={key}
              label={label}
              reading={limitReading(window, now, showUsed)}
              now={now}
              accountLabel={accountLabel}
              showUsed={showUsed}
            />
          ))}
      </div>
    </ThreadDetailsSection>
  );
}

/** Picks the limits the card shows. Synced with the other client settings. */
function LimitsMenu({
  rows,
  hidden,
}: {
  readonly rows: ReadonlyArray<{ readonly key: string; readonly label: string }>;
  readonly hidden: ReadonlyArray<string>;
}) {
  const gt = useGT();
  return (
    <Menu>
      <MenuTrigger
        render={
          <button
            type="button"
            aria-label={gt`Choose which limits to show`}
            className="me-1.5 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground opacity-0 outline-none group-hover/account:opacity-100 hover:bg-black/[0.035] hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] data-popup-open:opacity-100 dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08] pointer-coarse:size-9 pointer-coarse:opacity-100"
          />
        }
      >
        <SlidersHorizontalIcon aria-hidden className="size-3.5" />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuGroup>
          <MenuGroupLabel>{gt`Show limits`}</MenuGroupLabel>
          {rows.map(({ key, label }) => (
            <MenuCheckboxItem
              key={key}
              checked={!hidden.includes(key)}
              onCheckedChange={(checked) => {
                const others = getClientSettings().threadDetailsHiddenLimits.filter(
                  (entry) => entry !== key,
                );
                updateClientSettings({
                  threadDetailsHiddenLimits: checked ? others : [...others, key],
                });
              }}
            >
              {label}
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}

/** Limits that need T3 to read the agent's sign-in, which the user has not allowed yet. */
function UsageAccessRow({
  environmentId,
  instanceId,
  providers,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly providers: readonly ServerProvider[];
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const canAnswer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const provider = providers.find((entry) => entry.instanceId === instanceId);
  if (provider === undefined) return null;
  return (
    <>
      <div className="col-span-3 grid h-6 grid-cols-subgrid items-center px-2.5">
        <span className="text-muted-foreground">
          {gt({ context: "usage limits row label" })`Limits`}
        </span>
        <span className="col-span-2 text-end">
          {canAnswer ? (
            <Button size="micro" variant="outline" onClick={() => setOpen(true)}>
              {gt({ context: "allow reading an agent's usage limits" })`Set up`}
            </Button>
          ) : (
            <span className="text-muted-foreground">{gt`Unavailable`}</span>
          )}
        </span>
      </div>
      {open ? (
        <UsageAccessDialog
          prompts={[
            {
              environmentId,
              environmentLabel: "",
              instanceId,
              driver: provider.driver,
            },
          ]}
          onOpenChange={setOpen}
        />
      ) : null}
    </>
  );
}

/** The thread's context window. The bar fills as context is used; the tick marks auto-compaction. */
export function ThreadDetailsContext({
  usage,
  onOpenDetails,
}: {
  readonly usage: ContextWindowSnapshot;
  /** Opens the full view, which also has the provider's compaction settings. */
  readonly onOpenDetails: () => void;
}) {
  const maxTokens = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const used =
    maxTokens !== null && usage.usedPercentage !== null
      ? Math.round(Math.max(0, Math.min(100, usage.usedPercentage)))
      : null;
  const threshold = usage.autoCompactThreshold ?? null;
  const { inputTokens = null, cachedInputTokens = null, outputTokens = null } = usage;
  const tick =
    maxTokens !== null && threshold !== null && threshold > 0 && threshold < maxTokens
      ? (threshold / maxTokens) * 100
      : null;
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const usedTokens = formatContextWindowTokens(usage.usedTokens, locale);
  const breakdown = usage.contextBreakdown != null ? deriveContextBreakdown(usage) : null;
  const nowMinute = useNowMinute();
  const when = formatRelativeTimeLabel(usage.updatedAt, m, Date.parse(`${nowMinute}:00Z`));
  const [breakdownExpanded, setBreakdownExpanded] = useAtom(contextBreakdownExpandedAtom);
  // NVDA splits browse mode lines at 100 characters, so the spoken details stay shorter than the tooltip.
  const description = [
    maxTokens !== null
      ? gt`${{ used: usedTokens }} of ${{ max: formatContextWindowTokens(maxTokens, locale) }} tokens`
      : null,
    inputTokens !== null
      ? gt`Input: ${{ tokens: formatContextWindowTokens(inputTokens, locale) }}`
      : null,
    inputTokens !== null && cachedInputTokens !== null && cachedInputTokens > 0
      ? gt({
          context: "input tokens read from the cache",
        })`Cached: ${{ tokens: formatContextWindowTokens(cachedInputTokens, locale) }}`
      : null,
    outputTokens !== null
      ? gt`Output: ${{ tokens: formatContextWindowTokens(outputTokens, locale) }}`
      : null,
    threshold !== null && threshold > 0
      ? gt({
          context: "token count at which the context is compacted automatically",
        })`Compacts at ${{ tokens: formatContextWindowTokens(threshold, locale) }}`
      : null,
  ].filter((detail) => detail !== null);
  return (
    <ThreadDetailsSection
      headingId="thread-details-context-heading"
      title={gt`Context window`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
        <UsageRow
          label={gt({ context: "context window row label" })`Context`}
          fill={used}
          tone={used === null ? null : used >= 90 ? "error" : used >= 80 ? "warning" : null}
          tick={tick}
          muted
          onActivate={onOpenDetails}
          interactiveTooltip
          value={
            maxTokens !== null
              ? `${usedTokens} / ${formatContextWindowTokens(maxTokens, locale)}`
              : usedTokens
          }
          ariaValue={used !== null ? gt`${{ used }}% used` : gt`${{ usedTokens }} tokens used`}
          description={description}
          tooltip={
            <>
              <span className="text-foreground">
                {used !== null
                  ? gt`Context: ${{ used }}% used`
                  : gt`Context: ${{ usedTokens }} tokens used`}
              </span>
              {maxTokens !== null ? (
                <span className="text-muted-foreground">
                  {gt`${{ used: usage.usedTokens.toLocaleString(locale) }} of ${{ max: maxTokens.toLocaleString(locale) }} tokens`}
                </span>
              ) : null}
              {inputTokens !== null ? (
                <span className="text-muted-foreground">
                  {cachedInputTokens !== null && cachedInputTokens > 0
                    ? gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}, ${{ cached: cachedInputTokens.toLocaleString(locale) }} cached`
                    : gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}`}
                </span>
              ) : null}
              {outputTokens !== null ? (
                <span className="text-muted-foreground">
                  {gt`Output: ${{ tokens: outputTokens.toLocaleString(locale) }}`}
                </span>
              ) : null}
              {threshold !== null && threshold > 0 ? (
                <span className="text-muted-foreground">
                  {formatContextWindowCompactionMessage(threshold, m, locale)}
                </span>
              ) : null}
              <span className="text-muted-foreground">{gt`Updated ${{ when }}`}</span>
              {breakdown !== null ? (
                <Collapsible open={breakdownExpanded} onOpenChange={setBreakdownExpanded}>
                  <CollapsibleTrigger className="group -ms-1 mt-1 flex h-6 cursor-pointer items-center gap-1 rounded-md px-1 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <ChevronRightIcon
                      aria-hidden
                      className="size-3.5 transition-transform rtl:-scale-x-100 group-data-panel-open:rotate-90 motion-reduce:transition-none"
                    />
                    {gt({ context: "toggle for what fills the context window" })`Breakdown`}
                  </CollapsibleTrigger>
                  <CollapsiblePanel>
                    <div className="flex w-64 flex-col gap-2 pt-1">
                      <ContextBreakdownBar rows={breakdown.rows} />
                      <ContextBreakdownList rows={breakdown.rows} />
                    </div>
                  </CollapsiblePanel>
                </Collapsible>
              ) : null}
            </>
          }
        />
      </div>
    </ThreadDetailsSection>
  );
}

function limitReading(
  window: ServerProviderUsageWindow | LimitPoolWindow,
  now: number,
  showUsed: boolean,
) {
  const pool = "members" in window ? window : null;
  const left = pool ? pool.remainingPercent : remainingPercent(window);
  const displayed = usageLimitDisplayPercent(left, showUsed);
  const pace = pool ? pool.pace : paceOf(window, now);
  const timeLeft = pool ? pool.paceRemainingPercent : paceRemainingPercent(window, now);
  const next = pool && nextPoolReset(pool, now);
  // A pooled limit can be ahead on average but refill before it runs out.
  const untilReset = pool ? next && paceRemainingPercent(next.member.window, now) : timeLeft;
  const ahead =
    pace === "ahead" && left > 0 && untilReset !== null && left < untilReset && untilReset < 100;
  return { window, pool, left, displayed, pace, timeLeft, next, tone: limitTone(left, ahead) };
}

function LimitRow({
  label,
  reading,
  now,
  accountLabel,
  showUsed,
}: {
  readonly label: string;
  readonly reading: ReturnType<typeof limitReading>;
  readonly now: number;
  readonly accountLabel: string | undefined;
  readonly showUsed: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const { window, pool, left, displayed, pace, timeLeft, next, tone } = reading;
  const accounts = pool?.members.length ?? 1;
  const from = pool && poolSources(pool);
  const sourceLabels = from
    ? [...from.hubs, ...(from.signedIn ? [gt`Signed-in accounts`] : [])]
    : [];
  const resetsAt = "members" in window ? next?.member.window.resetsAt : window.resetsAt;
  const resetAt = resetsAt ? Date.parse(resetsAt) : Number.NaN;
  const reset =
    resetsAt && resetAt > now
      ? {
          duration: formatDuration(resetAt - now, m),
          time: formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m),
        }
      : null;
  const details = [
    accountLabel || null,
    pace && timeLeft !== null
      ? `${m(PACE_LABEL[pace])} · ${gt`${{ timeLeft }}% of the window left`}`
      : null,
    reset
      ? accounts > 1 && next
        ? gt`+${{ percent: next.restoresPercent }}% in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
        : gt`Resets in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
      : null,
    sourceLabels.length > 0 ? gt`From ${{ sources: sourceLabels.join(", ") }}` : null,
  ].filter((detail) => detail !== null);
  const title = showUsed
    ? accounts > 1
      ? gt`${{ label: window.label }}: ${{ used: displayed }}% used across ${{ accounts }} accounts`
      : gt`${{ label: window.label }}: ${{ used: displayed }}% used`
    : accounts > 1
      ? gt`${{ label: window.label }}: ${{ left }}% left across ${{ accounts }} accounts`
      : gt`${{ label: window.label }}: ${{ left }}% left`;
  return (
    <UsageRow
      label={label}
      fill={displayed}
      tone={tone}
      tick={timeLeft === null ? null : usageLimitDisplayPercent(timeLeft, showUsed)}
      value={`${displayed}%`}
      ariaValue={showUsed ? gt`${{ used: displayed }}% used` : gt`${{ left }}% left`}
      description={details}
      opensUsage
      tooltip={
        <>
          <span className="text-foreground">{title}</span>
          {details.map((detail) => (
            <span key={detail} className="text-muted-foreground">
              {detail}
            </span>
          ))}
        </>
      }
    />
  );
}

/** One label, hairline, and value row; the whole row opens the details tooltip. With `opensUsage` it links to the usage page. */
export function UsageRow({
  label,
  fill,
  tone,
  tick = null,
  value,
  ariaValue = value,
  description = [],
  tooltip,
  muted = false,
  opensUsage = false,
  onActivate,
  interactiveTooltip = false,
}: {
  readonly label: string;
  /** Bar fill from 0 to 100. Null hides the bar. */
  readonly fill: number | null;
  readonly tone: UsageTone;
  /** A marker on the bar, from 0 to 100. */
  readonly tick?: number | null;
  readonly value: string;
  readonly ariaValue?: string;
  /** Tooltip details a screen reader reads after the value, as part of the row's name. */
  readonly description?: readonly string[];
  readonly tooltip: ReactNode;
  readonly muted?: boolean;
  readonly opensUsage?: boolean;
  /** Makes the row a button that runs this, such as opening a detail dialog. */
  readonly onActivate?: () => void;
  /** Keeps the tooltip open under the pointer, for one that holds a control. */
  readonly interactiveTooltip?: boolean;
}) {
  const gt = useGT();
  // A description is only read on focus, so NVDA browse mode would skip these details.
  const rowProps = {
    "aria-label": [gt`${{ label }}: ${{ value: ariaValue }}`, ...description].join(". "),
    className: cn(
      "col-span-3 grid h-6 grid-cols-subgrid items-center rounded-lg px-2.5 outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08]",
      opensUsage || onActivate
        ? "group cursor-pointer active:bg-black/[0.06] dark:active:bg-white/[0.12]"
        : "cursor-default",
    ),
  };
  const trigger = opensUsage ? (
    <Link to="/usage" onClick={openUsageLimits} {...rowProps} />
  ) : onActivate ? (
    <button type="button" onClick={onActivate} {...rowProps} />
  ) : (
    // Without a role, NVDA browse mode ignores the label and reads the visible text.
    <div role="img" tabIndex={0} {...rowProps} />
  );
  const cells = (
    <>
      <span className="max-w-28 truncate text-muted-foreground group-hover:text-foreground">
        {label}
      </span>
      {fill !== null ? (
        <span className="relative h-[3px] rounded-full bg-muted-foreground/30 dark:bg-muted-foreground/20 forced-colors:outline">
          {fill > 0 ? (
            <span
              className={cn(
                "absolute inset-y-0 left-0 rounded-full",
                "forced-colors:bg-[Highlight]",
                tone === "error"
                  ? "bg-error"
                  : tone === "warning"
                    ? "bg-warning"
                    : muted
                      ? "bg-muted-foreground"
                      : "bg-foreground/80",
              )}
              style={{ width: `max(${fill}%, 6px)` }}
            />
          ) : null}
          {tick !== null ? (
            <span
              aria-hidden
              className="absolute -top-[3px] h-[9px] w-px -translate-x-1/2 bg-foreground/75"
              style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
            />
          ) : null}
        </span>
      ) : null}
      <span
        className={cn(
          // Text-only rows span the bar column so they never widen the shared value column.
          "text-end font-medium whitespace-nowrap tabular-nums",
          fill === null && "col-span-2",
          tone === "error"
            ? "text-error-foreground"
            : tone === "warning"
              ? "text-warning-foreground"
              : fill === null
                ? "text-muted-foreground"
                : "text-foreground/80",
        )}
      >
        {value}
      </span>
    </>
  );
  if (interactiveTooltip) {
    return (
      <PreviewCard>
        <PreviewCardTrigger delay={250} closeDelay={150} render={trigger}>
          {cells}
        </PreviewCardTrigger>
        <PreviewCardPopup side="left" sideOffset={16}>
          <div className="flex flex-col gap-0.5 px-3 py-2 text-xs">{tooltip}</div>
        </PreviewCardPopup>
      </PreviewCard>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger render={trigger}>{cells}</TooltipTrigger>
      {/* Rows sit 8px inside the card; clear its edge instead of overlapping it. */}
      <TooltipPopup side="left" sideOffset={16} describesTrigger={description.length === 0}>
        <div className="flex flex-col gap-0.5">
          {tooltip}
          {opensUsage ? <span className="text-muted-foreground">{gt`Open usage`}</span> : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}
