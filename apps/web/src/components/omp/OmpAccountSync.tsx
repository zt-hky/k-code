import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import type { OmpSyncStatus } from "@t3tools/contracts/ompControl";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { Link } from "@tanstack/react-router";
import { T, part, plural, useGT } from "gt-react";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  LinkIcon,
  PlugIcon,
  RefreshCwIcon,
  ShareIcon,
  SquareIcon,
  UnlinkIcon,
  UsersIcon,
  WifiIcon,
  WifiOffIcon,
} from "lucide-react";
import { useState } from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import { cn } from "~/lib/utils";
import { acpFailureMessage, reportAcpFailure } from "../../hooks/useAcpNativeSessions";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useEnvironmentProviders, useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { OmpGroupTitle, OmpIconButton, OmpInfo } from "./ompUi";
import { addressKind, pickDefaultHost, type OmpSyncMachine } from "./ompSync.logic";
import { useOmpSyncStatuses } from "./useOmpSyncStatuses";

interface Machine extends OmpSyncMachine {
  readonly instanceId: ProviderInstanceId;
  readonly accounts: number | null;
}

interface SharePlan {
  readonly host: Machine;
  readonly address: string | null;
  readonly clients: ReadonlyArray<Machine>;
}

interface ShareStep {
  readonly key: string;
  readonly label: string;
  readonly state: "running" | "done" | "failed";
  readonly detail?: string;
}

interface ShareOutcome {
  readonly tone: "success" | "error";
  readonly parts: ReadonlyArray<string>;
  readonly note: string | null;
}

/**
 * Sign in once and use the account on every connected computer. The panel drives the host and
 * each client through the environment connections this browser already holds, so the access token
 * lives in memory for the length of one call.
 */
export function OmpAccountSync(props: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
}) {
  const gt = useGT();
  const { environments } = useEnvironments();
  const providersByEnvironment = useEnvironmentProviders();
  const startHost = useAtomCommand(serverEnvironment.startOmpSyncHost, { reportFailure: false });
  const stopHost = useAtomCommand(serverEnvironment.stopOmpSyncHost, { reportFailure: false });
  const readHostAccess = useAtomCommand(serverEnvironment.readOmpSyncHostAccess, {
    reportFailure: false,
  });
  const connect = useAtomCommand(serverEnvironment.connectOmpSync, { reportFailure: false });
  const disconnect = useAtomCommand(serverEnvironment.disconnectOmpSync, { reportFailure: false });

  const machines: ReadonlyArray<Machine> = environments
    .flatMap((environment): Machine[] => {
      if (environment.connection.phase !== "connected") return [];
      const providers = providersByEnvironment.get(environment.environmentId) ?? [];
      const provider =
        environment.environmentId === props.environmentId
          ? providers.find((candidate) => candidate.instanceId === props.instanceId)
          : providers.find(
              (candidate) =>
                candidate.driver === "ohmypi" &&
                candidate.enabled &&
                candidate.accountSync === true,
            );
      if (provider === undefined) return [];
      const config = environment.serverConfig;
      return [
        {
          environmentId: environment.environmentId,
          instanceId: provider.instanceId,
          label: environment.label,
          kind: config?.settings?.environmentIcon ?? config?.environment.platform.machine,
          os: config?.environment.platform.os,
          accounts: provider.usageLimitAccounts?.length ?? null,
        },
      ];
    })
    .toSorted(
      (a, b) =>
        Number(b.environmentId === props.environmentId) -
        Number(a.environmentId === props.environmentId),
    );
  const machineById = new Map(machines.map((machine) => [machine.environmentId, machine]));
  const iconKindById = new Map(
    environments.map((environment) => [
      environment.environmentId,
      resolveEnvironmentMachineKind(environment.serverConfig),
    ]),
  );

  const { statuses, errors, loading, reload, replace } = useOmpSyncStatuses(machines, {
    loadKey: machines.map((m) => `${m.environmentId}:${m.instanceId}`).join(","),
  });

  const [hostChoice, setHostChoice] = useState<EnvironmentId | null>(null);
  const [addressChoice, setAddressChoice] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<EnvironmentId>>(new Set());
  const [steps, setSteps] = useState<ReadonlyArray<ShareStep>>([]);
  const [outcome, setOutcome] = useState<ShareOutcome | null>(null);
  const [lastPlan, setLastPlan] = useState<SharePlan | null>(null);
  const [running, setRunning] = useState(false);
  const [busyId, setBusyId] = useState<EnvironmentId | null>(null);
  const [manual, setManual] = useState({ url: "", token: "" });

  const hostId =
    hostChoice !== null && machineById.has(hostChoice)
      ? hostChoice
      : pickDefaultHost(machines, statuses);
  const host = hostId === null ? null : (machineById.get(hostId) ?? null);
  const hostStatus = host === null ? undefined : statuses.get(host.environmentId);
  const hosting = hostStatus?.role === "host";
  const addresses = hostStatus?.hostAddresses ?? [];
  const address =
    addressChoice !== null && addresses.includes(addressChoice)
      ? addressChoice
      : (addresses[0] ?? null);
  const ordered = host === null ? machines : [host, ...machines.filter((m) => m !== host)];
  const hasHost = machines.some((machine) => statuses.get(machine.environmentId)?.role === "host");
  const clients = machines.filter(
    (machine) => machine !== host && statuses.get(machine.environmentId)?.role !== "client",
  );
  const selectedClients = clients.filter((machine) => !skipped.has(machine.environmentId));
  const canShare =
    !running &&
    host !== null &&
    selectedClients.length > 0 &&
    (address !== null || hostStatus?.reachable === true);

  const addressLabel = (candidate: string) =>
    addressKind(candidate) === "tailnet"
      ? gt`${{ address: candidate }} · Tailscale`
      : gt`${{ address: candidate }} · LAN`;

  const resultParts = (
    uploaded: number,
    kept: number,
    hostLabel: string,
  ): ReadonlyArray<string> => {
    const uploadedCount = uploaded;
    const keptCount = kept;
    const parts = [
      ...(uploaded > 0
        ? [
            gt`${plural(
              { count: uploadedCount },
              {
                one: part`${{ count: uploadedCount }} account uploaded`,
                other: part`${{ count: uploadedCount }} accounts uploaded`,
              },
            )}`,
          ]
        : []),
      ...(kept > 0 ? [gt`${{ count: keptCount }} already newer on ${{ host: hostLabel }}`] : []),
    ];
    return parts.length > 0 ? parts : [gt`Everything was already shared`];
  };

  const upsertStep = (step: ShareStep) =>
    setSteps((current) =>
      current.some((existing) => existing.key === step.key)
        ? current.map((existing) => (existing.key === step.key ? step : existing))
        : [...current, step],
    );

  const share = useStableCallback(async (plan: SharePlan) => {
    const { host: target } = plan;
    const targetLabel = target.label;
    setRunning(true);
    setOutcome(null);
    setSteps([]);
    setLastPlan(plan);
    const finish = async (next: ShareOutcome) => {
      setOutcome(next);
      setRunning(false);
      await reload();
    };

    const current = statuses.get(target.environmentId);
    const hostAddress = plan.address ?? current?.hostAddresses[0] ?? null;
    if (current?.role !== "host" || !current.reachable) {
      const key = "host";
      const label = gt`Start sharing on ${{ label: targetLabel }}`;
      if (hostAddress === null) {
        const detail = gt`No private network address found.`;
        upsertStep({ key, label, state: "failed", detail });
        return finish({ tone: "error", parts: [detail], note: null });
      }
      upsertStep({ key, label, state: "running" });
      const started = await startHost({
        environmentId: target.environmentId,
        input: { instanceId: target.instanceId, address: hostAddress },
      });
      if (started._tag !== "Success") {
        const detail = acpFailureMessage(started) ?? gt`Could not start sharing.`;
        upsertStep({ key, label, state: "failed", detail });
        return finish({ tone: "error", parts: [detail], note: null });
      }
      replace(target.environmentId, started.value);
      upsertStep({ key, label, state: "done" });
    }

    const access = await readHostAccess({
      environmentId: target.environmentId,
      input: { instanceId: target.instanceId },
    });
    if (access._tag !== "Success") {
      const detail = acpFailureMessage(access) ?? gt`Could not read the host's access.`;
      upsertStep({
        key: "access",
        label: gt`Read access from ${{ label: targetLabel }}`,
        state: "failed",
        detail,
      });
      return finish({ tone: "error", parts: [detail], note: null });
    }

    let uploaded = 0;
    let kept = 0;
    let failures = 0;
    let note: string | null = null;
    for (const client of plan.clients) {
      const key = client.environmentId;
      const clientLabel = client.label;
      const label = gt`Connect ${{ label: clientLabel }}`;
      upsertStep({ key, label, state: "running" });
      const connected = await connect({
        environmentId: client.environmentId,
        input: {
          instanceId: client.instanceId,
          url: access.value.url,
          token: access.value.token,
        },
      });
      if (connected._tag !== "Success") {
        failures += 1;
        upsertStep({
          key,
          label,
          state: "failed",
          detail: acpFailureMessage(connected) ?? gt`Could not connect.`,
        });
        continue;
      }
      uploaded += connected.value.uploaded;
      kept += connected.value.kept;
      note = connected.value.status.message ?? note;
      replace(client.environmentId, connected.value.status);
      upsertStep({ key, label, state: "done" });
    }
    if (failures === plan.clients.length) {
      return finish({ tone: "error", parts: [gt`No computer could connect.`], note });
    }
    return finish({
      tone: failures > 0 ? "error" : "success",
      parts: [
        ...resultParts(uploaded, kept, targetLabel),
        ...(failures > 0 ? [gt`${{ count: failures }} failed`] : []),
      ],
      note,
    });
  });

  const stopSharing = async (machine: Machine) => {
    const label = machine.label;
    const confirmed = await requestConfirmDialog(
      gt`Stop sharing sign-ins from ${{ label }}?\nThe other computers keep using it until you disconnect them.`,
    );
    if (confirmed === false) return;
    setBusyId(machine.environmentId);
    const result = await stopHost({
      environmentId: machine.environmentId,
      input: { instanceId: machine.instanceId },
    });
    setBusyId(null);
    if (result._tag === "Success") replace(machine.environmentId, result.value);
    else reportAcpFailure(gt`Could not stop sharing`, result);
  };

  const disconnectMachine = async (machine: Machine) => {
    const label = machine.label;
    const confirmed = await requestConfirmDialog(
      gt`Disconnect ${{ label }}?\nIt goes back to the sign-ins stored on that computer.`,
    );
    if (confirmed === false) return;
    setBusyId(machine.environmentId);
    const result = await disconnect({
      environmentId: machine.environmentId,
      input: { instanceId: machine.instanceId },
    });
    setBusyId(null);
    if (result._tag === "Success") {
      replace(machine.environmentId, result.value);
      setOutcome({
        tone: "success",
        parts: [gt`${{ label }} disconnected`],
        note: result.value.message,
      });
    } else {
      reportAcpFailure(gt`Could not disconnect`, result);
    }
  };

  const connectManual = async () => {
    const url = manual.url.trim();
    const token = manual.token.trim();
    if (url === "" || token === "") return;
    setBusyId(props.environmentId);
    const result = await connect({
      environmentId: props.environmentId,
      input: { instanceId: props.instanceId, url, token },
    });
    setBusyId(null);
    setManual({ url: "", token: "" });
    if (result._tag === "Success") {
      replace(props.environmentId, result.value.status);
      setOutcome({
        tone: "success",
        parts: resultParts(result.value.uploaded, result.value.kept, gt`the host`),
        note: result.value.status.message,
      });
    } else {
      reportAcpFailure(gt`Could not connect`, result);
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <OmpGroupTitle
        trailing={
          <span className="flex items-center gap-0.5">
            <OmpInfo
              label={gt`About sharing sign-ins`}
              text={
                <T>
                  Sign in once, on any computer. If two computers have the same account, the newest
                  sign-in is kept. One computer hosts the sign-ins and renews them; the others use
                  them. If the host is off for about an hour, the others cannot renew until it is
                  back. Traffic is plain HTTP: use a private network such as Tailscale.
                </T>
              }
            />
            <OmpIconButton
              label={gt`Refresh`}
              icon={RefreshCwIcon}
              busy={loading}
              onClick={() => void reload()}
            />
          </span>
        }
      >
        <T>Share sign-ins</T>
      </OmpGroupTitle>

      <div className="flex flex-wrap items-stretch gap-2">
        {ordered.map((machine, index) => {
          const status = statuses.get(machine.environmentId);
          const next = ordered[index + 1];
          const nextConnected =
            next !== undefined && statuses.get(next.environmentId)?.role === "client";
          return (
            <div key={machine.environmentId} className="flex items-center gap-2">
              <MachineCard
                machine={machine}
                iconKind={iconKindById.get(machine.environmentId) ?? "server"}
                status={status}
                error={errors.get(machine.environmentId)}
                busy={busyId === machine.environmentId}
                chosen={
                  status?.role === "none" && machine !== host && !running
                    ? !skipped.has(machine.environmentId)
                    : null
                }
                onChosenChange={(chosen) =>
                  setSkipped((current) => {
                    const nextSet = new Set(current);
                    if (chosen) nextSet.delete(machine.environmentId);
                    else nextSet.add(machine.environmentId);
                    return nextSet;
                  })
                }
                onStop={() => void stopSharing(machine)}
                onDisconnect={() => void disconnectMachine(machine)}
                onConnect={
                  hasHost && host !== null && status?.role === "none" && machine !== host
                    ? () => void share({ host, address: null, clients: [machine] })
                    : undefined
                }
              />
              {next === undefined ? null : (
                <span
                  className={nextConnected ? "text-success-foreground" : "text-muted-foreground/50"}
                >
                  {nextConnected ? (
                    <LinkIcon className="size-4" aria-label={gt`Connected`} />
                  ) : (
                    <UnlinkIcon className="size-4" aria-label={gt`Not connected`} />
                  )}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {machines.length < 2 ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed px-3 py-2.5">
          <span className="text-sm text-muted-foreground">
            <T>Connect another computer to share sign-ins.</T>
          </span>
          <Button size="xs" variant="outline" render={<Link to="/settings/connections" />}>
            <PlugIcon />
            <T>Add</T>
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={host?.environmentId ?? ""}
            onValueChange={(next) => {
              if (typeof next === "string") {
                setHostChoice(next as EnvironmentId);
                setAddressChoice(null);
              }
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label={gt`Host computer`}
              className="w-40"
              disabled={running || hasHost}
            >
              <SelectValue>{host?.label ?? gt`Host`}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {machines
                .filter((machine) => statuses.get(machine.environmentId)?.role !== "client")
                .map((machine) => (
                  <SelectItem key={machine.environmentId} value={machine.environmentId}>
                    {machine.label}
                  </SelectItem>
                ))}
            </SelectPopup>
          </Select>
          {hosting || addresses.length === 0 ? null : (
            <Select
              value={address ?? ""}
              onValueChange={(next) => typeof next === "string" && setAddressChoice(next)}
            >
              <SelectTrigger
                size="sm"
                aria-label={gt`Host address`}
                className="w-52"
                disabled={running}
              >
                <SelectValue>{address === null ? gt`Address` : addressLabel(address)}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {addresses.map((candidate) => (
                  <SelectItem key={candidate} value={candidate}>
                    {addressLabel(candidate)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          )}
          {hosting || addresses.length > 0 || host === null ? null : (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span className="inline-flex items-center gap-1 text-xs text-warning-foreground" />
                }
              >
                <AlertCircleIcon className="size-4" />
                <T>No private address</T>
              </TooltipTrigger>
              <TooltipPopup>
                <T>Join a private network such as Tailscale on the host first.</T>
              </TooltipPopup>
            </Tooltip>
          )}
          <Button
            size="sm"
            className="ms-auto"
            disabled={!canShare}
            onClick={() => host !== null && void share({ host, address, clients: selectedClients })}
          >
            {running ? <Spinner className="size-4" /> : <ShareIcon />}
            <T>Share sign-ins</T>
          </Button>
        </div>
      )}

      {steps.length > 0 ? (
        <ul className="flex flex-col gap-1" aria-live="polite">
          {steps.map((step) => (
            <li key={step.key} className="flex items-start gap-2 text-sm">
              <span className="mt-0.5 shrink-0">
                {step.state === "running" ? (
                  <Spinner className="size-4" />
                ) : step.state === "done" ? (
                  <CheckCircle2Icon className="size-4 text-success-foreground" />
                ) : (
                  <AlertCircleIcon className="size-4 text-destructive-foreground" />
                )}
              </span>
              <span className="min-w-0">
                {step.label}
                {step.detail === undefined ? null : (
                  <span className="block text-xs text-destructive-foreground">{step.detail}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {outcome === null ? null : (
        <div
          className={cn(
            "flex items-center gap-2 rounded-lg px-3 py-2 text-sm",
            outcome.tone === "success"
              ? "bg-success/8 text-success-foreground"
              : "bg-destructive/8 text-destructive-foreground",
          )}
        >
          {outcome.tone === "success" ? (
            <CheckCircle2Icon className="size-4 shrink-0" />
          ) : (
            <AlertCircleIcon className="size-4 shrink-0" />
          )}
          <span className="min-w-0 flex-1">{outcome.parts.join(" · ")}</span>
          {outcome.note === null ? null : (
            <OmpInfo text={outcome.note} label={gt`What happens next`} />
          )}
          {outcome.tone === "error" && lastPlan !== null && !running ? (
            <OmpIconButton
              label={gt`Retry`}
              icon={RefreshCwIcon}
              onClick={() => void share(lastPlan)}
            />
          ) : null}
        </div>
      )}

      <Collapsible>
        <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ChevronRightIcon className="size-3.5 transition-transform group-data-panel-open:rotate-90" />
          <T>Advanced</T>
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <div className="flex flex-col gap-2 pt-2">
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <T>Use a host by address</T>
              <OmpInfo
                text={
                  <T>
                    Connects this computer to a host that is not in the list above. Copy its address
                    and token from the host's panel.
                  </T>
                }
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                size="sm"
                className="min-w-0 flex-1 basis-48"
                aria-label={gt`Host address`}
                placeholder="http://100.x.y.z:8765"
                value={manual.url}
                onChange={(event) => setManual({ ...manual, url: event.target.value })}
              />
              <Input
                size="sm"
                type="password"
                autoComplete="off"
                className="min-w-0 flex-1 basis-40"
                aria-label={gt`Access token`}
                placeholder={gt`Access token`}
                value={manual.token}
                onChange={(event) => setManual({ ...manual, token: event.target.value })}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={
                  busyId === props.environmentId ||
                  manual.url.trim() === "" ||
                  manual.token.trim() === ""
                }
                onClick={() => void connectManual()}
              >
                {busyId === props.environmentId ? <Spinner className="size-4" /> : <LinkIcon />}
                <T>Connect</T>
              </Button>
            </div>
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </section>
  );
}

function MachineCard(props: {
  readonly machine: Machine;
  readonly iconKind: EnvironmentMachineKind;
  readonly status: OmpSyncStatus | undefined;
  readonly error: string | undefined;
  readonly busy: boolean;
  /** Whether this computer is picked for the next share; null when it cannot be picked. */
  readonly chosen: boolean | null;
  readonly onChosenChange: (chosen: boolean) => void;
  readonly onStop: () => void;
  readonly onDisconnect: () => void;
  readonly onConnect: (() => void) | undefined;
}) {
  const gt = useGT();
  const { machine, status } = props;
  const role = status?.role ?? "none";
  const label = machine.label;
  const roleLabel =
    role === "host"
      ? gt({ context: "sign-in sharing role" })`Host`
      : role === "client"
        ? gt`Connected`
        : gt`Own sign-ins`;
  const detail = props.error ?? status?.message ?? status?.url ?? null;
  return (
    <div
      className={cn(
        "flex min-w-40 flex-col gap-2 rounded-xl border bg-card px-3 py-2.5",
        role !== "none" && "border-primary/30",
      )}
    >
      <div className="flex items-center gap-2">
        {props.chosen === null ? null : (
          <Checkbox
            checked={props.chosen}
            onCheckedChange={(checked) => props.onChosenChange(checked === true)}
            aria-label={gt`Include ${{ label }}`}
          />
        )}
        <EnvironmentMachineIcon
          kind={props.iconKind}
          className="size-4 shrink-0 text-muted-foreground"
        />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{machine.label}</span>
        {role === "host" ? (
          <OmpIconButton
            label={gt`Stop sharing`}
            icon={SquareIcon}
            busy={props.busy}
            onClick={props.onStop}
          />
        ) : role === "client" ? (
          <OmpIconButton
            label={gt`Disconnect`}
            icon={UnlinkIcon}
            busy={props.busy}
            onClick={props.onDisconnect}
          />
        ) : props.onConnect !== undefined ? (
          <OmpIconButton
            label={gt`Connect to the host`}
            icon={LinkIcon}
            busy={props.busy}
            onClick={props.onConnect}
          />
        ) : null}
      </div>
      <div className="flex items-center gap-1.5">
        <Badge variant={role === "none" ? "outline" : "info"} size="sm">
          {roleLabel}
        </Badge>
        {status === undefined || role === "none" ? null : (
          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  className={cn(
                    "inline-flex",
                    status.reachable ? "text-success-foreground" : "text-warning-foreground",
                  )}
                />
              }
            >
              {status.reachable ? (
                <WifiIcon className="size-4" aria-label={gt`Reachable`} />
              ) : (
                <WifiOffIcon className="size-4" aria-label={gt`Not reachable`} />
              )}
            </TooltipTrigger>
            <TooltipPopup>
              {detail ?? (status.reachable ? gt`Reachable` : gt`Not reachable`)}
            </TooltipPopup>
          </Tooltip>
        )}
        {machine.accounts === null ? null : (
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="ms-auto inline-flex items-center gap-1 text-xs text-muted-foreground" />
              }
            >
              <UsersIcon className="size-3.5" aria-label={gt`Accounts`} />
              {machine.accounts}
            </TooltipTrigger>
            <TooltipPopup>
              <T>Signed-in accounts</T>
            </TooltipPopup>
          </Tooltip>
        )}
      </div>
      {props.error === undefined ? null : (
        <span className="text-xs text-destructive-foreground">{props.error}</span>
      )}
    </div>
  );
}
