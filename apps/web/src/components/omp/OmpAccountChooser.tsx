import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { OMP_ACCOUNT_AUTOMATIC } from "@t3tools/contracts/ompControl";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageAccount } from "@t3tools/contracts/providerUsageLimits";
import {
  accountRows,
  soleUpstream,
  type AccountRow,
  type AccountRowQuota,
  type ThreadAccount,
} from "@t3tools/client-runtime/ompAccountRows";
import {
  accountSelector,
  findChosenAccount,
  modelUpstreamProvider,
} from "@t3tools/client-runtime/sessionPin";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";
import {
  BanIcon,
  ChevronDownIcon,
  CircleHelpIcon,
  KeyRoundIcon,
  PlusIcon,
  RefreshCwIcon,
  ShuffleIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import type { ComposerThreadTarget } from "../../composerDraftStore";
import { useClientSettings } from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { OmpModelLoginDialog } from "../settings/OmpModelLoginDialog";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { AccountChip } from "../usage/UsageLimitsPooled";
import { useOmpAccountChoice } from "./useOmpAccountChoice";

type AccessState = NonNullable<ServerProviderUsageAccount["access"]>["state"];

export const ACCESS_ICON: Record<AccessState, LucideIcon> = {
  org_rejected: BanIcon,
  sign_in_needed: KeyRoundIcon,
  no_usage: CircleHelpIcon,
};

const ICON_BUTTON =
  "inline-flex size-5 items-center justify-center rounded-full outline-none hover:bg-foreground/[0.08] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:size-9";

export function useAccessLabel() {
  const gt = useGT();
  return (state: AccessState) =>
    state === "org_rejected"
      ? gt`No seat`
      : state === "sign_in_needed"
        ? gt`Sign in again`
        : gt`No data`;
}

export function AccountName({
  value,
  className,
}: {
  readonly value: string;
  readonly className?: string;
}) {
  const reveal = useClientSettings((settings) => settings.revealAccountEmails);
  return (
    <span dir="auto" className={cn("min-w-0 truncate", className)}>
      {reveal ? value : value.split("@")[0]}
    </span>
  );
}

export function Avatar({ value }: { readonly value: string }) {
  return (
    <span className="inline-flex shrink-0 [&_[role=img]]:size-6 [&_[role=img]]:text-2xs">
      <AccountChip email={value} />
    </span>
  );
}

function MiniBar({
  label,
  quota,
  now,
}: {
  readonly label: string;
  readonly quota: AccountRowQuota;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const tone =
    quota.left <= 10
      ? "bg-error-foreground"
      : quota.left <= 20
        ? "bg-warning-foreground"
        : "bg-foreground/60";
  const resets = formatResetsIn(quota.window, now, m, "in");
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="flex items-center gap-1.5 text-2xs text-muted-foreground tabular-nums" />
        }
      >
        <span className="w-7">{label}</span>
        <span className="h-1 w-12 overflow-hidden rounded-full bg-foreground/10">
          <span
            className={cn("block h-full rounded-full", tone)}
            style={{ width: `${quota.left}%` }}
          />
        </span>
        <span className="w-8 text-end text-foreground">{quota.left}%</span>
        {resets ? <span className="min-w-0 truncate">{resets}</span> : null}
      </TooltipTrigger>
      <TooltipPopup>
        {quota.window.label}: {gt`${{ left: quota.left }}% left`}
        {resets ? ` · ${resets}` : ""}
      </TooltipPopup>
    </Tooltip>
  );
}

function AccountOptionBody({ row, now }: { readonly row: AccountRow; readonly now: number }) {
  const gt = useGT();
  const detail = [row.account.plan, row.account.organization].filter(Boolean).join(" · ");
  return (
    <span className="flex min-w-0 items-center gap-2.5 py-0.5">
      <Avatar value={row.selector} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-2">
          <AccountName value={row.selector} className="text-sm text-foreground" />
          {detail ? (
            <span className="truncate text-2xs text-muted-foreground">{detail}</span>
          ) : null}
        </span>
        {row.session ? <MiniBar label={gt`5h`} quota={row.session} now={now} /> : null}
        {row.weekly ? <MiniBar label={gt`Week`} quota={row.weekly} now={now} /> : null}
      </span>
    </span>
  );
}

/**
 * The thread's Oh My Pi account: Automatic, or one of the accounts for the model's upstream login.
 * The choice rides the model selection (`omp.account`), so it works on a draft with text in the
 * composer and applies to the thread's next turn.
 */
export function OmpAccountChooser(props: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly composerDraftTarget: ComposerThreadTarget;
  readonly threadRef: ScopedThreadRef | null;
  /** The model the composer shows. */
  readonly model: string | null;
  /** The account the thread runs on, named also while the choice is Automatic. */
  readonly serving?: ThreadAccount | undefined;
  readonly className?: string;
  readonly trigger?: ReactNode;
}) {
  const { environmentId, instanceId } = props;
  const gt = useGT();
  const m = useMessages();
  const accessLabel = useAccessLabel();
  const { provider, accounts, selection, selector, busy, choose, check } = useOmpAccountChoice({
    environmentId,
    instanceId,
    composerDraftTarget: props.composerDraftTarget,
    threadRef: props.threadRef,
    model: props.model,
  });
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const [signInOpen, setSignInOpen] = useState(false);
  const revealEmails = useClientSettings((settings) => settings.revealAccountEmails);

  const upstream = modelUpstreamProvider(selection?.model) ?? soleUpstream(accounts);
  const rows = accountRows(accounts, upstream);
  const chosen = findChosenAccount(
    rows.map((row) => row.account),
    upstream,
    selector,
  );
  const chosenRow = rows.find((row) => row.account === chosen);
  const automatic = chosen === undefined ? props.serving : undefined;
  const automaticName = automatic && accountSelector(automatic.account);
  const shownName = chosen ? selector : automaticName;
  const automaticShown = (revealEmails ? automaticName : automaticName?.split("@")[0]) ?? "";
  const canWrite = selection !== null && provider !== undefined;
  if (provider === undefined || rows.length === 0) return null;

  const blocked = chosenRow !== undefined && !chosenRow.usable;
  const chosenAccess = chosenRow?.account.access;
  const BlockedIcon = chosenAccess ? ACCESS_ICON[chosenAccess.state] : null;
  return (
    <div className={cn("flex min-w-0 flex-col", props.className)}>
      <Menu>
        <MenuTrigger
          render={
            <button
              type="button"
              disabled={!canWrite}
              aria-label={
                chosen
                  ? gt`Account for this thread: ${{ account: selector ?? "" }}. Change account`
                  : automaticName
                    ? gt`Account for this thread: automatic, ${{ account: automaticName }}. Change account`
                    : gt`Account for this thread: automatic. Change account`
              }
              className="group flex h-6 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-start text-xs outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default data-popup-open:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08] pointer-coarse:h-11"
            />
          }
        >
          {props.trigger ?? (
            <>
              {shownName ? (
                <>
                  <AccountChip email={shownName} />
                  <AccountName value={shownName} className="text-foreground/80" />
                </>
              ) : (
                <ShuffleIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              {chosen ? null : (
                <span className="shrink-0 text-muted-foreground">
                  {automatic?.source === "likely"
                    ? gt`Auto · likely`
                    : automaticName
                      ? gt({ context: "the account is picked automatically" })`Auto`
                      : gt`Automatic`}
                </span>
              )}
              {blocked && BlockedIcon ? (
                <BlockedIcon aria-hidden className="size-3.5 shrink-0 text-warning-foreground" />
              ) : null}
              {busy ? (
                <Spinner size="sm" tone="muted" />
              ) : (
                <ChevronDownIcon
                  aria-hidden
                  className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 group-data-popup-open:opacity-100 pointer-coarse:opacity-100"
                />
              )}
            </>
          )}
        </MenuTrigger>
        <MenuPopup align="start" className="w-80 max-w-[calc(100vw-2rem)]">
          <MenuRadioGroup
            value={chosen ? (selector ?? OMP_ACCOUNT_AUTOMATIC) : OMP_ACCOUNT_AUTOMATIC}
            onValueChange={(value) => void choose(value)}
          >
            <MenuRadioItem value={OMP_ACCOUNT_AUTOMATIC} closeOnClick>
              <span className="flex items-center gap-2.5">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground/[0.06] text-muted-foreground">
                  <ShuffleIcon aria-hidden className="size-3.5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm">{gt`Automatic`}</span>
                  {automatic && automatic.source !== "only" ? (
                    <span className="text-2xs text-wrap text-muted-foreground">
                      {automatic.source === "likely"
                        ? gt`Oh My Pi picks when you send. ${{ account: automaticShown }} is likely next.`
                        : gt`${{ account: automaticShown }} ran the last turn.`}
                    </span>
                  ) : null}
                </span>
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
            {rows
              .filter((row) => row.usable)
              .map((row) => (
                <MenuRadioItem key={row.account.id} value={row.selector} closeOnClick>
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <AccountOptionBody row={row} now={now} />
                    </span>
                    <MenuRadioItemIndicator />
                  </span>
                </MenuRadioItem>
              ))}
          </MenuRadioGroup>
          {rows
            .filter((row) => !row.usable)
            .map((row) => {
              const access = row.account.access;
              if (!access) return null;
              const Icon = ACCESS_ICON[access.state];
              const signIn = access.state === "sign_in_needed";
              const retry =
                access.retryAt === undefined
                  ? null
                  : formatResetsIn(
                      {
                        id: "retry",
                        kind: "other",
                        label: "",
                        usedPercent: 0,
                        resetsAt: access.retryAt,
                      },
                      now,
                      m,
                      "in",
                    );
              return (
                <Tooltip key={row.account.id}>
                  <TooltipTrigger
                    render={
                      <MenuItem
                        closeOnClick={signIn}
                        onClick={() =>
                          signIn ? setSignInOpen(true) : void check(row.account.credentialId)
                        }
                      />
                    }
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2.5 opacity-70">
                      <Avatar value={row.selector} />
                      <AccountName value={row.selector} className="flex-1 text-sm" />
                      <span className="flex shrink-0 items-center gap-1 text-2xs text-warning-foreground">
                        <Icon aria-hidden className="size-3.5" />
                        {accessLabel(access.state)}
                      </span>
                      {signIn ? (
                        <KeyRoundIcon aria-hidden className="size-3.5 text-muted-foreground" />
                      ) : (
                        <RefreshCwIcon aria-hidden className="size-3.5 text-muted-foreground" />
                      )}
                    </span>
                  </TooltipTrigger>
                  <TooltipPopup>
                    {access.message ?? accessLabel(access.state)}
                    {retry ? ` · ${gt`Oh My Pi tries again ${{ when: retry }}`}` : ""}
                  </TooltipPopup>
                </Tooltip>
              );
            })}
          <MenuSeparator />
          <MenuItem onClick={() => setSignInOpen(true)}>
            <PlusIcon aria-hidden />
            {gt`Sign in to another account`}
          </MenuItem>
        </MenuPopup>
      </Menu>
      {blocked && chosenAccess ? (
        <span className="flex items-center gap-1 px-2.5 pb-1 text-2xs text-warning-foreground">
          <TriangleAlertIcon aria-hidden className="size-3 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{accessLabel(chosenAccess.state)}</span>
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`Check again`}
                  className={ICON_BUTTON}
                  onClick={() => void check(chosen?.credentialId)}
                />
              }
            >
              <RefreshCwIcon aria-hidden className="size-3" />
            </TooltipTrigger>
            <TooltipPopup>{gt`Check again`}</TooltipPopup>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`Use Automatic`}
                  className={ICON_BUTTON}
                  onClick={() => void choose(OMP_ACCOUNT_AUTOMATIC)}
                />
              }
            >
              <ShuffleIcon aria-hidden className="size-3" />
            </TooltipTrigger>
            <TooltipPopup>{gt`Use Automatic`}</TooltipPopup>
          </Tooltip>
        </span>
      ) : null}
      <OmpModelLoginDialog
        environmentId={environmentId}
        instanceId={instanceId}
        open={signInOpen}
        onOpenChange={setSignInOpen}
      />
    </div>
  );
}
