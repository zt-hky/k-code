import type {
  ServerProviderUsageAccount,
  ServerProviderUsageWindow,
} from "@t3tools/contracts/providerUsageLimits";
import { remainingPercent } from "@t3tools/shared/usageLimits";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";
import {
  EllipsisIcon,
  LogOutIcon,
  PlusIcon,
  RefreshCwIcon,
  ServerIcon,
  UsersRoundIcon,
} from "lucide-react";
import { useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { reportAcpFailure } from "../../hooks/useAcpNativeSessions";
import { ensureLocalApi } from "../../localApi";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { OmpModelLoginDialog } from "../settings/OmpModelLoginDialog";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { shortWindowLabel } from "../usage/usageAccounts.logic";
import { cn } from "../../lib/utils";
import { toastManager } from "../ui/toast";
import {
  ACCESS_ICON,
  AccountName,
  Avatar,
  OmpAccountChooser,
  useAccessLabel,
} from "./OmpAccountChooser";
import { OmpAccountSync } from "./OmpAccountSync";
import { OmpEmptyState, OmpPanelShell } from "./OmpPanelShell";
import { OmpGroupTitle, OmpIconButton, OmpInfo, OmpTabs } from "./ompUi";
import { accountName, groupAccounts } from "./ompAccounts.logic";
import type { OmpPanelProps } from "./ompPanelTypes";
import { useOmpResource } from "./useOmpResource";

type Tab = "accounts" | "sync";

/** One usage window in fixed columns, so the same window lines up across accounts. */
function QuotaCell(props: {
  readonly window: ServerProviderUsageWindow;
  readonly label: string;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const left = remainingPercent(props.window);
  const resets = formatResetsIn(props.window, props.now, m, "in");
  const tone =
    left <= 10 ? "bg-error-foreground" : left <= 20 ? "bg-warning-foreground" : "bg-foreground/60";
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="grid grid-cols-[6rem_3rem_2.25rem_minmax(0,1fr)] items-center gap-1.5 text-2xs text-muted-foreground tabular-nums" />
        }
      >
        <span className="truncate">{props.label}</span>
        <span className="h-1 overflow-hidden rounded-full bg-foreground/10">
          <span className={cn("block h-full rounded-full", tone)} style={{ width: `${left}%` }} />
        </span>
        <span className="text-end text-foreground">{left}%</span>
        <span className="truncate">{resets}</span>
      </TooltipTrigger>
      <TooltipPopup>
        {props.window.label}: {gt`${{ left }}% left`}
        {resets ? ` · ${resets}` : ""}
      </TooltipPopup>
    </Tooltip>
  );
}

function AccountRowView(props: {
  readonly account: ServerProviderUsageAccount;
  readonly now: number;
  readonly busy: boolean;
  readonly onRecheck: () => void;
  readonly onSignIn: (() => void) | undefined;
  readonly onSignOut: (() => void) | undefined;
}) {
  const { account, now } = props;
  const gt = useGT();
  const accessLabel = useAccessLabel();
  const name = accountName(account);
  const access = account.access;
  const AccessIcon = access === undefined ? null : ACCESS_ICON[access.state];
  const windows = account.usageLimits.windows.filter(
    (window) => window.kind === "session" || window.kind === "weekly",
  );
  return (
    <li className="flex min-h-11 items-center gap-2.5 py-1.5">
      <span className={access === undefined ? undefined : "opacity-50 grayscale"}>
        <Avatar value={name} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-1.5">
          <AccountName
            value={name}
            className={access === undefined ? "text-sm" : "text-sm text-muted-foreground"}
          />
          {account.plan !== undefined ? (
            <span className="shrink-0 text-2xs text-muted-foreground">{account.plan}</span>
          ) : null}
          {account.organization !== undefined ? (
            <OmpInfo label={gt`Organization`} text={account.organization} />
          ) : null}
        </span>
        {access !== undefined && AccessIcon !== null ? (
          <span className="flex items-center gap-1 text-2xs text-warning-foreground">
            <AccessIcon className="size-3" />
            {accessLabel(access.state)}
            <OmpInfo
              label={gt`Why`}
              text={
                <>
                  {access.message ?? accessLabel(access.state)}
                  {access.retryAt !== undefined ? (
                    <span className="mt-1 block">
                      {gt`omp retries ${{ time: new Date(access.retryAt).toLocaleString() }}`}
                    </span>
                  ) : null}
                </>
              }
            />
          </span>
        ) : (
          <span className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-x-4">
            {windows.map((window) => (
              <QuotaCell
                key={window.id}
                window={window}
                label={shortWindowLabel(window.label, account.nativeProviderLabel ?? null)}
                now={now}
              />
            ))}
          </span>
        )}
      </div>
      {access?.state === "sign_in_needed" ? (
        props.onSignIn === undefined ? null : (
          <Button size="xs" variant="outline" onClick={props.onSignIn}>
            {gt`Sign in`}
          </Button>
        )
      ) : access !== undefined ? (
        <OmpIconButton
          label={gt`Check again`}
          icon={RefreshCwIcon}
          busy={props.busy}
          disabled={props.busy}
          onClick={props.onRecheck}
        />
      ) : null}
      {props.onSignOut === undefined ? null : (
        <Menu>
          <MenuTrigger
            render={
              <Button size="icon-sm" variant="ghost" aria-label={gt`Actions for ${{ name }}`} />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem variant="destructive" onClick={props.onSignOut}>
              <LogOutIcon />
              {gt`Sign out`}
            </MenuItem>
          </MenuPopup>
        </Menu>
      )}
    </li>
  );
}

export function OmpAccountsPanel(props: OmpPanelProps) {
  const { target } = props;
  const gt = useGT();
  const refreshUsage = useAtomCommand(serverEnvironment.refreshOmpUsage, { reportFailure: false });
  const recheck = useAtomCommand(serverEnvironment.recheckOmpAccounts, { reportFailure: false });
  const signOut = useAtomCommand(serverEnvironment.signOutOmpLogin, { reportFailure: false });
  const [tab, setTab] = useState<Tab>("accounts");
  const [query, setQuery] = useState("");
  const [signInOpen, setSignInOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const input = { environmentId: target.environmentId, input: { instanceId: target.instanceId } };
  // Reading publishes the accounts on the provider, which updates `target.accounts`.
  const usage = useOmpResource(() => refreshUsage(input), {
    loadKey: `${target.environmentId}:${target.instanceId}`,
    enabled: target.agentControl,
  });
  const refreshNow = async () => {
    setBusy("refresh");
    const result = await refreshUsage({ ...input, input: { ...input.input, fresh: true } });
    setBusy(null);
    if (result._tag !== "Success") reportAcpFailure(gt`Could not refresh the limits`, result);
  };
  const accounts = target.accounts.length > 0 ? target.accounts : (usage.data?.accounts ?? []);
  const groups = groupAccounts(accounts, query);
  const signIn = target.modelProviderLogin ? () => setSignInOpen(true) : undefined;

  const recheckOne = async (account: ServerProviderUsageAccount) => {
    setBusy(account.id);
    const result = await recheck({
      environmentId: target.environmentId,
      input: {
        instanceId: target.instanceId,
        ...(account.credentialId === undefined ? {} : { credentialId: account.credentialId }),
      },
    });
    setBusy(null);
    if (result._tag !== "Success") {
      reportAcpFailure(gt`Could not check the account`, result);
      return;
    }
    const recovered = result.value.recovered.length;
    toastManager.add({
      type: recovered > 0 ? "success" : "info",
      title: recovered > 0 ? gt`Account works again` : gt`Still blocked`,
    });
    await usage.reload();
  };

  const signOutOne = async (account: ServerProviderUsageAccount, credentialId: number) => {
    const confirmed = await ensureLocalApi().dialogs.confirm(
      gt`Sign out ${{ name: accountName(account) }}? Terminal omp loses this account too.`,
      { variant: "destructive" },
    );
    if (!confirmed) return;
    const result = await signOut({
      environmentId: target.environmentId,
      input: { instanceId: target.instanceId, providerId: account.nativeProvider, credentialId },
    });
    if (result._tag !== "Success") {
      reportAcpFailure(gt`Could not sign out`, result);
      return;
    }
    await usage.reload();
  };

  return (
    <>
      <OmpPanelShell
        open={props.open}
        onOpenChange={props.onOpenChange}
        title={gt`Accounts`}
        icon={UsersRoundIcon}
        note={gt`Accounts are shared with omp in your terminal.`}
        actions={
          tab !== "accounts" ? undefined : (
            <>
              {target.agentControl ? (
                <OmpIconButton
                  label={gt`Refresh quota`}
                  icon={RefreshCwIcon}
                  busy={usage.loading || busy === "refresh"}
                  disabled={usage.loading || busy !== null}
                  onClick={() => void refreshNow()}
                />
              ) : null}
              {signIn === undefined ? null : (
                <Button size="sm" onClick={signIn}>
                  <PlusIcon />
                  {gt`Sign in`}
                </Button>
              )}
            </>
          )
        }
        tabs={
          <OmpTabs
            label={gt`Accounts`}
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "accounts", label: gt`Accounts`, icon: UsersRoundIcon },
              { id: "sync", label: gt`Sync between machines`, icon: ServerIcon },
            ]}
          />
        }
        {...(tab === "accounts"
          ? { search: { value: query, onChange: setQuery, placeholder: gt`Search accounts` } }
          : {})}
      >
        {tab === "sync" ? (
          <OmpAccountSync environmentId={target.environmentId} instanceId={target.instanceId} />
        ) : (
          <>
            <OmpAccountChooser
              model={target.model}
              environmentId={target.environmentId}
              instanceId={target.instanceId}
              composerDraftTarget={props.composerDraftTarget}
              threadRef={props.threadRef}
              className="pb-1"
            />
            {usage.error !== null ? (
              <p
                role="alert"
                className="flex items-center gap-2 py-1 text-xs text-destructive-foreground"
              >
                <span className="min-w-0 flex-1 truncate">{usage.error}</span>
                <OmpIconButton
                  label={gt`Retry`}
                  icon={RefreshCwIcon}
                  onClick={() => void usage.reload()}
                />
              </p>
            ) : null}
            {groups.length === 0 ? (
              usage.loading ? (
                <div className="flex justify-center py-10">
                  <Spinner className="size-5" />
                </div>
              ) : (
                <OmpEmptyState
                  icon={UsersRoundIcon}
                  text={accounts.length === 0 ? gt`No accounts yet.` : gt`No accounts match.`}
                  action={
                    accounts.length === 0 && signIn !== undefined ? (
                      <Button size="sm" variant="outline" onClick={signIn}>
                        <PlusIcon />
                        {gt`Sign in`}
                      </Button>
                    ) : undefined
                  }
                />
              )
            ) : (
              groups.map((group) => (
                <section key={group.providerId} aria-label={group.label}>
                  <OmpGroupTitle>{group.label}</OmpGroupTitle>
                  <ul>
                    {group.accounts.map((account) => {
                      const { credentialId } = account;
                      return (
                        <AccountRowView
                          key={account.id}
                          account={account}
                          now={now}
                          busy={busy === account.id}
                          onRecheck={() => void recheckOne(account)}
                          onSignIn={signIn}
                          onSignOut={
                            target.modelProviderLogin && credentialId !== undefined
                              ? () => void signOutOne(account, credentialId)
                              : undefined
                          }
                        />
                      );
                    })}
                  </ul>
                </section>
              ))
            )}
          </>
        )}
      </OmpPanelShell>
      {signInOpen ? (
        <OmpModelLoginDialog
          environmentId={target.environmentId}
          instanceId={target.instanceId}
          open={signInOpen}
          onOpenChange={(open) => {
            setSignInOpen(open);
            if (!open) void usage.reload();
          }}
        />
      ) : null}
    </>
  );
}
