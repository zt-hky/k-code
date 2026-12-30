import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OmpLoginProvider } from "@t3tools/contracts/acpRegistry";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import { useNavigate } from "@tanstack/react-router";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  AlertTriangleIcon,
  ArrowLeftRightIcon,
  ArrowUpDownIcon,
  BanIcon,
  CheckCircle2Icon,
  CheckIcon,
  CircleDashedIcon,
  ClockIcon,
  GaugeIcon,
  KeyRoundIcon,
  LayersIcon,
  LayoutListIcon,
  MonitorIcon,
  MoreHorizontalIcon,
  PlusIcon,
  RotateCcwIcon,
  Rows3Icon,
  SettingsIcon,
  UsersIcon,
  UserXIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";

import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { readEnvironmentScope } from "../../state/session";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { OmpAccountSync } from "../omp/OmpAccountSync";
import { providerClients } from "../settings/providerDriverMeta";
import { OmpModelLoginDialog } from "../settings/OmpModelLoginDialog";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { RefreshIcon } from "../ui/refresh-icon";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Skeleton } from "../ui/skeleton";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { PaceIcon, ResetCredits, barColor } from "./UsageLimits";
import { accountHue, accountInitials } from "./UsageLimitsPooled";
import {
  type AccountSort,
  type AccountStatus,
  collectManagedAccounts,
  groupAccounts,
  isDimmed,
  type MachineRef,
  type ManagedAccount,
  needsAttention,
  accountDisplayName,
  type ProviderGroup,
  shortWindowLabel,
  summarizeAccounts,
  type WindowView,
} from "./usageAccounts.logic";
import type { AccountMachineInput } from "./usageAccounts.logic";
import type { ServerProvider } from "@t3tools/contracts/server";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { type LimitPresentations, usageLimitDisplayPercent } from "@t3tools/shared/usageLimits";

type LimitsView = "accounts" | "combined";
type LimitsDensity = "comfortable" | "compact";

const STATUS = {
  healthy: { label: msg("Healthy"), icon: CheckCircle2Icon, variant: "success" },
  near: { label: msg("Near limit"), icon: AlertTriangleIcon, variant: "warning" },
  exhausted: { label: msg("Limit reached"), icon: BanIcon, variant: "error" },
  outdated: { label: msg("Outdated"), icon: ClockIcon, variant: "outline" },
  blocked: { label: msg("No seat"), icon: UserXIcon, variant: "error" },
  signIn: { label: msg("Sign in again"), icon: KeyRoundIcon, variant: "warning" },
  noData: { label: msg("No data"), icon: CircleDashedIcon, variant: "outline" },
} as const satisfies Record<
  AccountStatus,
  { label: unknown; icon: unknown; variant: "success" | "warning" | "error" | "outline" }
>;

const SORTS: ReadonlyArray<{
  readonly value: AccountSort;
  readonly label: string;
}> = [
  { value: "attention", label: msg("Needs attention") },
  { value: "name", label: msg("Name") },
  { value: "reset", label: msg("Next reset") },
];

const KIND_LABEL = {
  session: msg("Session"),
  weekly: msg("Weekly"),
  monthly: msg("Monthly"),
  other: msg("Other"),
} as const;

interface LoginTarget {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly label: string;
}

type LoginResult = { readonly providers: readonly OmpLoginProvider[] } | { readonly error: true };

const targetKey = (environmentId: EnvironmentId, instanceId: string) =>
  `${environmentId}\0${instanceId}`;

function loginTargets(
  presentations: LimitPresentations,
  flag: "modelProviderLogin" | "accountSync",
): readonly LoginTarget[] {
  return [...presentations].flatMap(([environmentId, presentation]) =>
    (presentation.serverConfig?.providers ?? [])
      .filter(
        (provider) =>
          provider.driver === "ohmypi" &&
          provider.enabled &&
          provider.installed &&
          provider[flag] === true,
      )
      .map((provider) => ({
        environmentId,
        instanceId: provider.instanceId,
        label: presentation.entry.target.label,
      })),
  );
}

/** Lists the stored Oh My Pi sign-ins of each machine, so accounts without a usage report still show. */
function useOmpLogins(targets: readonly LoginTarget[]) {
  const list = useAtomCommand(serverEnvironment.listOmpLoginProviders, { reportFailure: false });
  const [results, setResults] = useState<ReadonlyMap<string, LoginResult>>(new Map());
  const [version, setVersion] = useState(0);
  // The first line is the reload counter, so a reload re-runs the effect like a new machine does.
  const request = [
    String(version),
    ...targets.map((target) => targetKey(target.environmentId, target.instanceId)),
  ].join("\n");
  const load = useEffectEvent(
    async (
      environmentId: EnvironmentId,
      instanceId: ProviderInstanceId,
      current: () => boolean,
    ) => {
      if (!readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
      const result = await list({ environmentId, input: { instanceId } });
      if (!current()) return;
      const entry: LoginResult =
        result._tag === "Success" ? { providers: result.value.providers } : { error: true };
      setResults((previous) => new Map(previous).set(targetKey(environmentId, instanceId), entry));
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads stored sign-ins from each machine when the machine set changes or a reload is requested
  useEffect(() => {
    let current = true;
    for (const entry of request.split("\n").slice(1)) {
      const [environmentId, instanceId] = entry.split("\0");
      // oxlint-disable-next-line react/set-state-in-effect -- the state is set after the async read resolves, not during the effect
      void load(
        EnvironmentId.make(environmentId!),
        ProviderInstanceId.make(instanceId!),
        () => current,
      );
    }
    return () => {
      current = false;
    };
  }, [request]);
  return { results, reload: () => setVersion((current) => current + 1) };
}

function useAccountName() {
  const reveal = useClientSettings((settings) => settings.revealAccountEmails);
  return (account: ManagedAccount) => accountDisplayName(account.name, reveal);
}

function IconAction({
  label,
  onClick,
  disabled,
  busy,
  tone = "muted",
  children,
}: {
  readonly label: string;
  readonly onClick?: () => void;
  readonly disabled?: boolean;
  readonly busy?: boolean;
  readonly tone?: "muted" | "warning";
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-sm"
          variant={tone === "warning" ? "ghost-warning" : "ghost-muted"}
          aria-label={label}
          aria-busy={busy}
          disabled={disabled || busy}
          onClick={onClick}
        />
      }
      label={label}
    >
      {children}
    </SharedTooltipTrigger>
  );
}

function AccountAvatar({
  account,
  className,
}: {
  readonly account: ManagedAccount;
  readonly className?: string;
}) {
  const hue = accountHue(account.email ?? account.name);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
        className,
      )}
      style={{ backgroundColor: `oklch(0.88 0.07 ${hue})`, color: `oklch(0.32 0.1 ${hue})` }}
    >
      {accountInitials(account.email ?? `${account.name}@`)}
    </span>
  );
}

function StatusBadge({ account, now }: { readonly account: ManagedAccount; readonly now: number }) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const status = STATUS[account.status];
  if (account.status === "healthy") return null;
  const retry = account.access?.retryAt
    ? formatUpcomingTimestamp(account.access.retryAt, timestampFormat, now, undefined, m)
    : null;
  const detail = (() => {
    switch (account.status) {
      case "blocked":
        return retry
          ? gt`Its organization refuses this account, often because its seat moved. Oh My Pi tries again ${{ when: retry }}.`
          : gt`Its organization refuses this account, often because its seat moved.`;
      case "signIn":
        return gt`The sign-in expired or was revoked.`;
      case "exhausted":
        return gt`Every window you can use is spent until it resets.`;
      case "near":
        return gt`Less than a sixth of a window is left.`;
      case "outdated":
        return gt`Oh My Pi could not refresh these limits, so they may be wrong. The account may have lost its seat, or the provider is restricting how often limits are read.`;
      case "noData":
        if (account.reason === "needsAccess")
          return gt`Allow usage access to show this agent's limits.`;
        if (account.reason === "unsupported") return gt`This account has no subscription limits.`;
        if (account.reason === "probeFailed") return gt`Could not read limits.`;
        return account.credentialType === "api_key"
          ? gt`An API key has no subscription limits.`
          : gt`No limits reported.`;
      default:
        return null;
    }
  })();
  const Icon = status.icon;
  return (
    <SharedTooltipTrigger
      render={<Badge variant={status.variant} tabIndex={0} size="lg" />}
      label={
        <span className="flex max-w-64 flex-col gap-0.5">
          <span>{detail}</span>
          {account.access?.message ? (
            <span className="text-muted-foreground">{account.access.message}</span>
          ) : null}
        </span>
      }
    >
      <Icon aria-hidden />
      {m(status.label)}
    </SharedTooltipTrigger>
  );
}

function stateColor(window: WindowView, base: string): string {
  if (window.remaining === 0 && !window.overage) return "var(--color-destructive)";
  if (window.remaining <= 15 && !window.overage) return "var(--color-warning)";
  return base;
}

function WindowRow({
  window,
  providerLabel,
  checkedAt,
  color,
  now,
  dense,
}: {
  readonly window: WindowView;
  readonly providerLabel: string;
  readonly checkedAt: number | null;
  readonly color: string;
  readonly now: number;
  readonly dense: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const displayed = window.stale ? 0 : usageLimitDisplayPercent(window.remaining, showUsed);
  const pace =
    window.timeLeft === null || window.stale
      ? null
      : usageLimitDisplayPercent(window.timeLeft, showUsed);
  const resetsIn =
    window.resetsAt === null || window.stale ? null : formatDuration(window.resetsAt - now, m);
  const lastRead =
    checkedAt === null
      ? null
      : formatUpcomingTimestamp(
          new Date(checkedAt).toISOString(),
          timestampFormat,
          now,
          undefined,
          m,
        );
  const short = shortWindowLabel(window.label, providerLabel);
  const exact =
    window.resetsAt === null
      ? null
      : formatUpcomingTimestamp(
          new Date(window.resetsAt).toISOString(),
          timestampFormat,
          now,
          undefined,
          m,
        );
  const elapsed = window.timeLeft === null ? null : 100 - window.timeLeft;
  const used = window.used;
  const paceText =
    window.pace === "ahead"
      ? gt`Spending faster than time passes: ${{ used }}% used with ${{ elapsed }}% of the window gone.`
      : window.pace === "under"
        ? gt`Spending slower than time passes: ${{ used }}% used with ${{ elapsed }}% of the window gone.`
        : window.pace === "on"
          ? gt`On pace: ${{ used }}% used with ${{ elapsed }}% of the window gone.`
          : null;
  const label = window.stale
    ? lastRead
      ? gt`${{ name: short }}: reading expired. Last read ${{ lastRead }}`
      : gt`${{ name: short }}: reading expired`
    : showUsed
      ? gt`${{ name: short }}: ${{ percent: displayed }}% used`
      : gt`${{ name: short }}: ${{ percent: displayed }}% left`;
  const projectedIn =
    window.projectedAt === null ? null : formatDuration(window.projectedAt - now, m);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_3rem_1.25rem_4.5rem] items-center gap-x-2 gap-y-1.5 sm:grid-cols-[9rem_minmax(0,1fr)_3rem_1.25rem_4.5rem] sm:gap-x-3">
      <SharedTooltipTrigger
        render={
          <span
            tabIndex={0}
            className="min-w-0 rounded-sm text-sm leading-tight break-words text-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
        label={window.label}
      >
        {short}
      </SharedTooltipTrigger>
      <SharedTooltipTrigger
        render={
          <div
            role="img"
            aria-label={resetsIn ? `${label}, ${gt`resets in ${{ resetsIn }}`}` : label}
            tabIndex={0}
            className="relative order-last col-span-4 flex h-5 items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:order-none sm:col-span-1"
          />
        }
        label={
          <span className="flex max-w-64 flex-col gap-0.5">
            <span className="text-foreground">{label}</span>
            {paceText ? <span className="text-muted-foreground">{paceText}</span> : null}
            {projectedIn ? (
              <span className="text-warning-foreground">
                {gt`At this rate it runs out in ${{ projectedIn }}, before it resets.`}
              </span>
            ) : null}
            {exact && !window.stale ? (
              <span className="text-muted-foreground">{gt`Resets ${{ exact }}`}</span>
            ) : null}
          </span>
        }
      >
        <span
          className={cn("relative block w-full rounded-full bg-muted", dense ? "h-1.5" : "h-2")}
        >
          {displayed > 0 ? (
            <span
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ width: `${displayed}%`, backgroundColor: color }}
            />
          ) : null}
          {pace !== null ? (
            <span
              aria-hidden
              className="absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground ring-1 ring-background"
              style={{ left: `clamp(2px, ${pace}%, calc(100% - 2px))` }}
            />
          ) : null}
        </span>
      </SharedTooltipTrigger>
      <span
        className={cn(
          "text-right text-sm font-semibold tabular-nums",
          window.stale ? "text-muted-foreground" : "text-foreground",
        )}
      >
        {window.stale ? "–" : `${displayed}%`}
        <span className="sr-only">{showUsed ? gt` used` : gt` left`}</span>
      </span>
      <span className="flex size-5 items-center justify-center">
        {projectedIn ? (
          <AlertTriangleIcon className="size-3.5 text-warning-foreground" aria-hidden />
        ) : window.pace ? (
          <PaceIcon pace={window.pace} />
        ) : null}
      </span>
      <span className="flex items-center justify-end gap-1 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
        <ClockIcon className="size-3 shrink-0" aria-hidden />
        {resetsIn ?? "–"}
      </span>
    </div>
  );
}

function MachineChips({ machines }: { readonly machines: readonly MachineRef[] }) {
  return (
    <>
      {machines.map((machine) => (
        <Badge key={`${machine.environmentId}:${machine.instanceId}`} variant="outline" size="lg">
          <MonitorIcon aria-hidden />
          {machine.label}
        </Badge>
      ))}
    </>
  );
}

function useRefreshMachines(afterRefresh: () => void) {
  const gt = useGT();
  const refreshOmp = useAtomCommand(serverEnvironment.refreshOmpUsage, { reportFailure: false });
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  return async (machines: readonly MachineRef[]) => {
    const ompTargets = new Map<
      string,
      { machine: MachineRef; provider: string; credentialIds: Set<number> }
    >();
    const others = new Set<EnvironmentId>();
    for (const machine of machines) {
      if (machine.instanceId === null || machine.providerId === null) {
        others.add(machine.environmentId);
        continue;
      }
      const key = `${targetKey(machine.environmentId, machine.instanceId)}\0${machine.providerId}`;
      const target = ompTargets.get(key) ?? {
        machine,
        provider: machine.providerId,
        credentialIds: new Set<number>(),
      };
      if (machine.credentialId !== null) target.credentialIds.add(machine.credentialId);
      ompTargets.set(key, target);
    }
    let failed = false;
    let unread = 0;
    const refreshOmpTargets = async () => {
      // One at a time: machines can share one omp host, and the next then takes its new reading
      // instead of asking the provider again.
      for (const { machine, provider, credentialIds } of ompTargets.values()) {
        const result = await refreshOmp({
          environmentId: machine.environmentId,
          input: { instanceId: machine.instanceId!, provider, fresh: true },
        });
        if (result._tag !== "Success") failed = true;
        else {
          const missed = result.value.unread?.filter((id) => credentialIds.has(id)).length ?? 0;
          unread = Math.max(unread, missed);
        }
      }
    };
    await Promise.all([
      refreshOmpTargets(),
      ...[...others].map(async (environmentId) => {
        const result = await refreshProviders({
          environmentId,
          input: { limitsOnly: true, fresh: true },
        });
        if (result._tag !== "Success") failed = true;
      }),
    ]);
    if (failed) {
      toastManager.add({ type: "error", title: gt`Could not refresh every machine` });
    } else if (unread > 0) {
      toastManager.add({
        type: "warning",
        title: gt`Some limits could not be read again`,
        description: gt`The provider may be restricting how often limits are read. Earlier readings stay until it answers.`,
      });
    }
    afterRefresh();
  };
}

function RefreshAction({
  machines,
  label,
  refresh,
}: {
  readonly machines: readonly MachineRef[];
  readonly label: string;
  readonly refresh: (machines: readonly MachineRef[]) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <IconAction
      label={label}
      busy={busy}
      onClick={() => {
        setBusy(true);
        void refresh(machines).finally(() => setBusy(false));
      }}
    >
      <RefreshIcon refreshing={busy} />
    </IconAction>
  );
}

interface AccountHandlers {
  readonly now: number;
  readonly dense: boolean;
  readonly refresh: (machines: readonly MachineRef[]) => Promise<void>;
  readonly onSignIn: (target: {
    environmentId: EnvironmentId;
    instanceId: ProviderInstanceId;
  }) => void;
  readonly onSignOut: (account: ManagedAccount, machine: MachineRef) => void;
  readonly onRechecked: () => void;
}

function RecheckAction({
  account,
  onRechecked,
}: {
  readonly account: ManagedAccount;
  readonly onRechecked: () => void;
}) {
  const gt = useGT();
  const accountName = useAccountName();
  const recheck = useAtomCommand(serverEnvironment.recheckOmpAccounts, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const machines = account.machines.filter(
    (machine) =>
      machine.instanceId !== null &&
      machine.credentialId !== null &&
      (machine.access?.state === "org_rejected" || machine.access?.state === "no_usage"),
  );
  if (machines.length === 0) return null;
  const run = async () => {
    setBusy(true);
    let recovered = 0;
    let failed = false;
    for (const machine of machines) {
      const result = await recheck({
        environmentId: machine.environmentId,
        input: { instanceId: machine.instanceId!, credentialId: machine.credentialId! },
      });
      if (result._tag === "Success") recovered += result.value.recovered.length;
      else failed = true;
    }
    setBusy(false);
    const name = accountName(account);
    toastManager.add(
      failed
        ? { type: "error", title: gt`Could not check ${{ name }}` }
        : recovered > 0
          ? { type: "success", title: gt`${{ name }} can be used again` }
          : { type: "warning", title: gt`${{ name }} is still refused` },
    );
    onRechecked();
  };
  return (
    <IconAction label={gt`Check again`} busy={busy} tone="warning" onClick={() => void run()}>
      <RotateCcwIcon />
    </IconAction>
  );
}

function AccountMenu({
  account,
  handlers,
}: {
  readonly account: ManagedAccount;
  readonly handlers: AccountHandlers;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const accountName = useAccountName();
  const signOuts = account.machines.filter(
    (machine) =>
      machine.instanceId !== null && machine.providerId !== null && machine.credentialId !== null,
  );
  const native = account.machines.some((machine) => machine.providerId === null);
  if (signOuts.length === 0 && !native) return null;
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt`More actions for ${{ name: accountName(account) }}`}
          />
        }
      >
        <MoreHorizontalIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        {native ? (
          <MenuItem onClick={() => void navigate({ to: "/settings/providers" })}>
            <SettingsIcon />
            <T>Provider settings</T>
          </MenuItem>
        ) : null}
        {native && signOuts.length > 0 ? <MenuSeparator /> : null}
        {signOuts.map((machine) => {
          const where = machine.label;
          return (
            <MenuItem
              key={`${machine.environmentId}:${machine.instanceId}`}
              variant="destructive"
              onClick={() => handlers.onSignOut(account, machine)}
            >
              <UserXIcon />
              {signOuts.length > 1 ? gt`Sign out on ${{ where }}` : gt`Sign out`}
            </MenuItem>
          );
        })}
      </MenuPopup>
    </Menu>
  );
}

function AccountCard({
  account,
  handlers,
}: {
  readonly account: ManagedAccount;
  readonly handlers: AccountHandlers;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const accountName = useAccountName();
  const { now, dense } = handlers;
  const dimmed = isDimmed(account.status);
  const color = normalizeProviderAccentColor(undefined) ?? barColor(account.group.driver);
  const checked =
    account.checkedAt === null
      ? null
      : now - account.checkedAt < 60_000
        ? gt`Checked just now`
        : gt`Checked ${{ ago: formatDuration(now - account.checkedAt, m) }} ago`;
  const ompMachine = account.machines.find(
    (machine) => machine.instanceId !== null && machine.providerId !== null,
  );
  const signInNeeded = account.status === "signIn";
  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-xl border border-border/70 bg-card p-3.5 sm:p-4",
        dimmed && "border-dashed bg-transparent",
      )}
    >
      <div className="flex items-start gap-3">
        <AccountAvatar
          account={account}
          className={cn(dimmed && "opacity-60", dense && "size-8")}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span dir="auto" className="min-w-0 truncate text-sm font-medium text-foreground">
              {accountName(account)}
            </span>
            {account.active ? (
              <SharedTooltipTrigger
                render={
                  <span
                    role="img"
                    aria-label={gt`Used first by Oh My Pi`}
                    tabIndex={0}
                    className="inline-flex rounded-sm text-success-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  />
                }
                label={gt`Used first by Oh My Pi`}
              >
                <CheckIcon className="size-3.5" aria-hidden />
              </SharedTooltipTrigger>
            ) : null}
            {account.plan ? (
              <Badge variant="secondary" size="lg">
                {account.plan}
              </Badge>
            ) : null}
            <StatusBadge account={account} now={now} />
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {account.organization && !dense ? (
              <span className="truncate">{account.organization}</span>
            ) : null}
            <MachineChips machines={account.machines} />
          </div>
        </div>
        <div className="-me-1 flex shrink-0 items-center">
          <RecheckAction account={account} onRechecked={handlers.onRechecked} />
          {signInNeeded ? (
            <IconAction
              label={gt`Sign in again`}
              tone="warning"
              onClick={() =>
                ompMachine
                  ? handlers.onSignIn({
                      environmentId: ompMachine.environmentId,
                      instanceId: ompMachine.instanceId!,
                    })
                  : void navigate({ to: "/settings/providers" })
              }
            >
              <KeyRoundIcon />
            </IconAction>
          ) : null}
          <RefreshAction
            machines={account.machines}
            refresh={handlers.refresh}
            label={checked ? gt`Refresh. ${{ checked }}` : gt`Refresh`}
          />
          <AccountMenu account={account} handlers={handlers} />
        </div>
      </div>
      {account.windows.length > 0 ? (
        <div className={cn("flex flex-col", dense ? "gap-1.5" : "gap-2.5", dimmed && "opacity-60")}>
          {account.windows.map((window) => (
            <WindowRow
              key={window.id}
              window={window}
              providerLabel={
                account.group.label ??
                providerClients.get(account.group.driver)?.label ??
                String(account.group.driver)
              }
              checkedAt={account.checkedAt}
              color={stateColor(window, color)}
              now={now}
              dense={dense}
            />
          ))}
        </div>
      ) : null}
      {account.redeem && (account.credits?.availableCount ?? 0) > 0 && account.credits ? (
        <ResetCredits
          environmentId={account.redeem.environmentId}
          input={account.redeem.input}
          credits={account.credits}
          now={now}
        />
      ) : null}
    </li>
  );
}

function GroupHeader({
  group,
  label,
  handlers,
  addTargets,
  onAdd,
}: {
  readonly group: ProviderGroup;
  readonly label: string;
  readonly handlers: AccountHandlers;
  readonly addTargets: readonly LoginTarget[];
  readonly onAdd: (target: LoginTarget) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const machines = group.accounts.flatMap((account) => account.machines);
  return (
    <div className="flex items-center gap-2">
      <ProviderInstanceIcon
        driverKind={group.driver}
        displayName={label}
        indicatorBackground="var(--background)"
        className="size-5"
        iconClassName="size-4 text-foreground/80"
      />
      <h2 className="text-sm font-medium text-foreground">{label}</h2>
      <Badge variant="outline" size="lg">
        {group.accounts.length}
      </Badge>
      {group.summary.length > 0 ? (
        <SharedTooltipTrigger
          render={
            <span
              tabIndex={0}
              className="flex items-center gap-2 rounded-sm text-xs text-muted-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
          label={gt`Average across the usable accounts`}
        >
          {group.summary.slice(0, 2).map((entry) => (
            <span key={entry.kind} className="inline-flex items-center gap-1">
              <span className="font-semibold text-foreground">
                {usageLimitDisplayPercent(entry.remaining, showUsed)}%
              </span>
              {m(KIND_LABEL[entry.kind])}
            </span>
          ))}
        </SharedTooltipTrigger>
      ) : null}
      <div className="ms-auto flex items-center">
        <AddAccountAction targets={addTargets} onAdd={onAdd} label={gt`Add ${{ label }} account`} />
        <RefreshAction
          machines={machines}
          refresh={handlers.refresh}
          label={gt`Refresh ${{ label }}`}
        />
      </div>
    </div>
  );
}

function AddAccountAction({
  targets,
  onAdd,
  label,
  primary = false,
}: {
  readonly targets: readonly LoginTarget[];
  readonly onAdd: (target: LoginTarget) => void;
  readonly label: string;
  readonly primary?: boolean;
}) {
  if (targets.length === 0) return null;
  const trigger = primary ? (
    <Button size="sm" />
  ) : (
    <Button size="icon-sm" variant="ghost-muted" aria-label={label} />
  );
  const content = primary ? (
    <>
      <PlusIcon />
      <span>{label}</span>
    </>
  ) : (
    <PlusIcon />
  );
  if (targets.length === 1) {
    const [target] = targets;
    return primary ? (
      <Button size="sm" onClick={() => onAdd(target!)}>
        {content}
      </Button>
    ) : (
      <IconAction label={label} onClick={() => onAdd(target!)}>
        <PlusIcon />
      </IconAction>
    );
  }
  return (
    <Menu>
      <MenuTrigger render={trigger}>{content}</MenuTrigger>
      <MenuPopup align="end">
        {targets.map((target) => (
          <MenuItem
            key={targetKey(target.environmentId, target.instanceId)}
            onClick={() => onAdd(target)}
          >
            <MonitorIcon />
            {target.label}
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

function SummaryTile({
  icon,
  value,
  label,
  detail,
  onClick,
  pressed,
}: {
  readonly icon: ReactNode;
  readonly value: string;
  readonly label: string;
  readonly detail?: string | null;
  readonly onClick?: () => void;
  readonly pressed?: boolean;
}) {
  const className = cn(
    "flex min-w-0 items-center gap-3 rounded-xl border border-border/70 px-3.5 py-2.5 text-start outline-none",
    onClick &&
      "cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-accent hover:bg-accent/50",
  );
  const body = (
    <>
      <span className="text-muted-foreground [&>svg]:size-4" aria-hidden>
        {icon}
      </span>
      <span className="flex min-w-0 flex-col items-start">
        <span className="text-lg leading-6 font-semibold text-foreground tabular-nums">
          {value}
        </span>
        <span className="truncate text-xs text-muted-foreground">{label}</span>
      </span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" aria-pressed={pressed} className={className} onClick={onClick}>
        {body}
      </button>
    );
  }
  return detail ? (
    <SharedTooltipTrigger render={<div tabIndex={0} className={className} />} label={detail}>
      {body}
    </SharedTooltipTrigger>
  ) : (
    <div className={className}>{body}</div>
  );
}

function SummaryStrip({
  accounts,
  now,
  attentionOnly,
  onToggleAttention,
}: {
  readonly accounts: readonly ManagedAccount[];
  readonly now: number;
  readonly attentionOnly: boolean;
  readonly onToggleAttention: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const accountName = useAccountName();
  const summary = summarizeAccounts(accounts);
  const lowest = summary.lowest;
  const lowestWhere = lowest ? `${accountName(lowest.account)} · ${lowest.window.label}` : null;
  const next = summary.nextReset;
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      <SummaryTile icon={<UsersIcon />} value={String(summary.signedIn)} label={gt`Accounts`} />
      {lowest ? (
        <SummaryTile
          icon={<GaugeIcon />}
          value={`${usageLimitDisplayPercent(lowest.remaining, showUsed)}%`}
          label={showUsed ? gt`Highest used` : gt`Lowest left`}
          detail={lowestWhere}
        />
      ) : null}
      {next ? (
        <SummaryTile
          icon={<ClockIcon />}
          value={formatDuration(Math.max(0, next.at - now), m)}
          label={gt`Next reset`}
          detail={accountName(next.account)}
        />
      ) : null}
      <SummaryTile
        icon={<AlertTriangleIcon />}
        value={String(summary.attention)}
        label={gt`Need attention`}
        onClick={onToggleAttention}
        pressed={attentionOnly}
      />
    </div>
  );
}

export function LimitsViewToggle({
  view,
  onViewChange,
}: {
  readonly view: LimitsView;
  readonly onViewChange: (view: LimitsView) => void;
}) {
  const gt = useGT();
  return (
    <ToggleGroup
      aria-label={gt`Limits view`}
      variant="segmented"
      value={[view]}
      onValueChange={(next) => {
        const value = next[0];
        if (value === "accounts" || value === "combined") onViewChange(value);
      }}
    >
      <Toggle value="accounts" aria-label={gt`Accounts`} title={gt`Accounts`}>
        <LayoutListIcon />
      </Toggle>
      <Toggle value="combined" aria-label={gt`Combined capacity`} title={gt`Combined capacity`}>
        <LayersIcon />
      </Toggle>
    </ToggleGroup>
  );
}

function SyncDialog({
  open,
  onOpenChange,
  targets,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly targets: readonly LoginTarget[];
}) {
  const gt = useGT();
  const [chosen, setChosen] = useState<string | null>(null);
  const current =
    targets.find((target) => targetKey(target.environmentId, target.instanceId) === chosen) ??
    targets[0];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Sync between machines</T>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          {current ? (
            <div className="flex flex-col gap-4">
              <Select
                value={targetKey(current.environmentId, current.instanceId)}
                onValueChange={(value) => setChosen(value)}
              >
                <SelectTrigger aria-label={gt`Machine`}>
                  <SelectValue>{current.label}</SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {targets.map((target) => (
                    <SelectItem
                      key={targetKey(target.environmentId, target.instanceId)}
                      value={targetKey(target.environmentId, target.instanceId)}
                    >
                      {target.label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
              <OmpAccountSync
                environmentId={current.environmentId}
                instanceId={current.instanceId}
              />
            </div>
          ) : null}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function SignOutDialog({
  target,
  open,
  onOpenChange,
  onDone,
}: {
  readonly target: { readonly account: ManagedAccount; readonly machine: MachineRef } | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onDone: () => void;
}) {
  const gt = useGT();
  const signOut = useAtomCommand(serverEnvironment.signOutOmpLogin, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const accountName = useAccountName();
  const name = target ? accountName(target.account) : "";
  const machine = target?.machine.label ?? "";
  const confirm = async () => {
    if (
      !target?.machine.instanceId ||
      !target.machine.providerId ||
      target.machine.credentialId === null
    ) {
      return;
    }
    setBusy(true);
    const result = await signOut({
      environmentId: target.machine.environmentId,
      input: {
        instanceId: target.machine.instanceId,
        providerId: target.machine.providerId,
        credentialId: target.machine.credentialId,
      },
    });
    setBusy(false);
    onOpenChange(false);
    toastManager.add(
      result._tag === "Success"
        ? { type: "success", title: gt`Signed out of ${{ name }}` }
        : { type: "error", title: gt`Could not sign out of ${{ name }}` },
    );
    onDone();
  };
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{gt`Sign out of ${{ name }}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {gt`This removes the account from ${{ machine }}. You can sign in again later.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </AlertDialogClose>
          <Button variant="destructive" disabled={busy} onClick={() => void confirm()}>
            <T>Sign out</T>
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}

function AccountsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} shape="card" className="h-14" />
        ))}
      </div>
      {[0, 1].map((index) => (
        <Skeleton key={index} shape="card" className="h-32" />
      ))}
    </div>
  );
}

export function UsageAccounts({
  presentations,
  hiddenDrivers,
  now,
  view,
  onViewChange,
  sort,
  onSortChange,
  density,
  onDensityChange,
}: {
  readonly presentations: LimitPresentations;
  readonly hiddenDrivers: ReadonlySet<ServerProvider["driver"]>;
  readonly now: number;
  readonly view: LimitsView;
  readonly onViewChange: (view: LimitsView) => void;
  readonly sort: AccountSort;
  readonly onSortChange: (sort: AccountSort) => void;
  readonly density: LimitsDensity;
  readonly onDensityChange: (density: LimitsDensity) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [signInTarget, setSignInTarget] = useState<LoginTarget | null>(null);
  const [signOutTarget, setSignOutTarget] = useState<{
    readonly account: ManagedAccount;
    readonly machine: MachineRef;
  } | null>(null);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);

  const loginTargetsNow = loginTargets(presentations, "modelProviderLogin");
  const syncTargets = loginTargets(presentations, "accountSync");
  const { results, reload } = useOmpLogins(loginTargetsNow);
  const refresh = useRefreshMachines(reload);

  const machines: AccountMachineInput[] = [...presentations].map(
    ([environmentId, presentation]) => ({
      environmentId,
      label: presentation.entry.target.label,
      providers: presentation.serverConfig?.providers ?? [],
      sources: presentation.serverConfig?.usageLimitSources,
      logins: loginTargetsNow.flatMap((target) => {
        const entry = results.get(targetKey(target.environmentId, target.instanceId));
        return target.environmentId === environmentId && entry && "providers" in entry
          ? [{ instanceId: target.instanceId, providers: entry.providers }]
          : [];
      }),
    }),
  );
  const accounts = collectManagedAccounts(machines, now, hiddenDrivers);
  const visible = attentionOnly
    ? accounts.filter((account) => needsAttention(account.status))
    : accounts;
  const groups = groupAccounts(
    visible,
    sort,
    (group) => group.label ?? providerClients.get(group.driver)?.label ?? String(group.driver),
  );
  const loading = [...presentations.values()].every(
    (presentation) => presentation.serverConfig === null,
  );
  const failedMachines = loginTargetsNow.filter((target) => {
    const entry = results.get(targetKey(target.environmentId, target.instanceId));
    return entry !== undefined && "error" in entry;
  });
  const dense = density === "compact";
  const handlers: AccountHandlers = {
    now,
    dense,
    refresh,
    onSignIn: (target) =>
      setSignInTarget(
        loginTargetsNow.find(
          (candidate) =>
            candidate.environmentId === target.environmentId &&
            candidate.instanceId === target.instanceId,
        ) ?? null,
      ),
    onSignOut: (account, machine) => {
      setSignOutTarget({ account, machine });
      setSignOutOpen(true);
    },
    onRechecked: reload,
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <LimitsViewToggle view={view} onViewChange={onViewChange} />
        <div className="ms-auto flex items-center gap-1">
          <Menu>
            <SharedTooltipTrigger
              render={
                <MenuTrigger
                  render={
                    <Button size="icon-sm" variant="ghost-muted" aria-label={gt`Sort accounts`} />
                  }
                />
              }
              label={gt`Sort accounts`}
            >
              <ArrowUpDownIcon />
            </SharedTooltipTrigger>
            <MenuPopup align="end">
              <MenuRadioGroup
                value={sort}
                onValueChange={(value) => {
                  const next = SORTS.find((option) => option.value === value);
                  if (next) onSortChange(next.value);
                }}
              >
                {SORTS.map((option) => (
                  <MenuRadioItem key={option.value} value={option.value}>
                    {m(option.label)}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuPopup>
          </Menu>
          <SharedTooltipTrigger
            render={
              <Toggle
                pressed={dense}
                onPressedChange={(pressed) => onDensityChange(pressed ? "compact" : "comfortable")}
                aria-label={gt`Compact rows`}
              />
            }
            label={gt`Compact rows`}
          >
            <Rows3Icon />
          </SharedTooltipTrigger>
          {syncTargets.length >= 2 ? (
            <IconAction label={gt`Sync between machines`} onClick={() => setSyncOpen(true)}>
              <ArrowLeftRightIcon />
            </IconAction>
          ) : null}
          <AddAccountAction
            primary
            targets={loginTargetsNow}
            onAdd={setSignInTarget}
            label={gt`Add account`}
          />
        </div>
      </div>
      {loading ? (
        <AccountsSkeleton />
      ) : (
        <>
          <SummaryStrip
            accounts={accounts}
            now={now}
            attentionOnly={attentionOnly}
            onToggleAttention={() => setAttentionOnly((current) => !current)}
          />
          {failedMachines.map((target) => (
            <div
              key={targetKey(target.environmentId, target.instanceId)}
              role="status"
              className="flex items-center gap-2 rounded-lg border border-warning/40 px-3 py-2 text-sm text-warning-foreground"
            >
              <AlertTriangleIcon className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                {gt`Could not read sign-ins on ${{ machine: target.label }}`}
              </span>
              <IconAction label={gt`Retry`} onClick={reload}>
                <RotateCcwIcon />
              </IconAction>
            </div>
          ))}
          {groups.length === 0 ? (
            <Empty size="compact">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  {attentionOnly ? <CheckCircle2Icon /> : <UsersIcon />}
                </EmptyMedia>
                <EmptyTitle>
                  {attentionOnly ? gt`Nothing needs attention` : gt`No accounts yet`}
                </EmptyTitle>
              </EmptyHeader>
              {attentionOnly ? (
                <Button variant="outline" onClick={() => setAttentionOnly(false)}>
                  <T>Show all accounts</T>
                </Button>
              ) : loginTargetsNow.length > 0 ? (
                <AddAccountAction
                  primary
                  targets={loginTargetsNow}
                  onAdd={setSignInTarget}
                  label={gt`Add account`}
                />
              ) : (
                <Button
                  variant="outline"
                  onClick={() => void navigate({ to: "/settings/providers" })}
                >
                  <SettingsIcon />
                  <T>Provider settings</T>
                </Button>
              )}
            </Empty>
          ) : (
            groups.map((group) => {
              const label =
                group.label ?? providerClients.get(group.driver)?.label ?? String(group.driver);
              return (
                <section key={group.key} aria-label={label} className="flex flex-col gap-2.5">
                  <GroupHeader
                    group={group}
                    label={label}
                    handlers={handlers}
                    addTargets={loginTargetsNow}
                    onAdd={setSignInTarget}
                  />
                  <ul className="flex flex-col gap-2.5">
                    {group.accounts.map((account) => (
                      <AccountCard key={account.key} account={account} handlers={handlers} />
                    ))}
                  </ul>
                </section>
              );
            })
          )}
        </>
      )}
      {signInTarget ? (
        <OmpModelLoginDialog
          environmentId={signInTarget.environmentId}
          instanceId={signInTarget.instanceId}
          open
          onOpenChange={(open) => {
            if (open) return;
            setSignInTarget(null);
            reload();
          }}
        />
      ) : null}
      <SignOutDialog
        target={signOutTarget}
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        onDone={reload}
      />
      <SyncDialog open={syncOpen} onOpenChange={setSyncOpen} targets={syncTargets} />
    </div>
  );
}
