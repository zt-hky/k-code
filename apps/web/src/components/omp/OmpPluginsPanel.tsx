import type { OmpPlugin } from "@t3tools/contracts/ompControl";
import { useGT, useMessages } from "gt-react";
import {
  ArrowUpCircleIcon,
  BlocksIcon,
  PackageIcon,
  PlusIcon,
  PuzzleIcon,
  ShieldAlertIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";

import { reportAcpFailure } from "../../hooks/useAcpNativeSessions";
import { ensureLocalApi } from "../../localApi";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { OmpEmptyState, OmpLoadGate, OmpPanelShell } from "./OmpPanelShell";
import { OmpGroupTitle, OmpIconButton, OmpInfo, OmpRow, OmpTabs } from "./ompUi";
import { groupItemsByKind, groupItemsBySource } from "./ompItems.logic";
import type { OmpPanelProps } from "./ompPanelTypes";
import { useOmpItems } from "./useOmpItems";
import { useOmpResource } from "./useOmpResource";

type Tab = "plugins" | "discovered";

const INSTALL_SOURCE = /^[^-\s]\S*$/;

function PluginsTab(props: OmpPanelProps & { readonly query: string }) {
  const { target } = props;
  const gt = useGT();
  const list = useAtomCommand(serverEnvironment.listOmpPlugins, { reportFailure: false });
  const install = useAtomCommand(serverEnvironment.installOmpPlugin, { reportFailure: false });
  const setEnabled = useAtomCommand(serverEnvironment.setOmpPluginEnabled, {
    reportFailure: false,
  });
  const uninstall = useAtomCommand(serverEnvironment.uninstallOmpPlugin, { reportFailure: false });
  const upgrade = useAtomCommand(serverEnvironment.upgradeOmpPlugin, { reportFailure: false });
  const plugins = useOmpResource(
    () => list({ environmentId: target.environmentId, input: { instanceId: target.instanceId } }),
    { loadKey: `${target.environmentId}:${target.instanceId}` },
  );
  const { setData } = plugins;
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const trimmed = source.trim();
  const needle = props.query.trim().toLowerCase();

  const report = (message: string) => toastManager.add({ type: "success", title: message });
  const base = { environmentId: target.environmentId };

  const doInstall = async () => {
    if (!INSTALL_SOURCE.test(trimmed) || busy !== null) return;
    setBusy("install");
    const result = await install({
      ...base,
      input: { instanceId: target.instanceId, source: trimmed },
    });
    setBusy(null);
    if (result._tag !== "Success") {
      reportAcpFailure(gt`Could not install the plugin`, result);
      return;
    }
    report(result.value.message);
    setSource("");
    await plugins.reload();
  };

  const toggle = async (plugin: OmpPlugin, enabled: boolean) => {
    const apply = (value: boolean) =>
      setData((current) =>
        current === null
          ? current
          : {
              plugins: current.plugins.map((entry) =>
                entry.name === plugin.name ? { ...entry, enabled: value } : entry,
              ),
            },
      );
    apply(enabled);
    const result = await setEnabled({
      ...base,
      input: { instanceId: target.instanceId, name: plugin.name, enabled },
    });
    if (result._tag === "Success") return;
    apply(plugin.enabled);
    reportAcpFailure(
      enabled
        ? gt`Could not enable ${{ name: plugin.name }}`
        : gt`Could not disable ${{ name: plugin.name }}`,
      result,
    );
  };

  const upgradeOne = async (plugin: OmpPlugin) => {
    setBusy(plugin.name);
    const result = await upgrade({
      ...base,
      input: { instanceId: target.instanceId, name: plugin.name },
    });
    setBusy(null);
    if (result._tag !== "Success") {
      reportAcpFailure(gt`Could not upgrade ${{ name: plugin.name }}`, result);
      return;
    }
    report(result.value.message);
    await plugins.reload();
  };

  const remove = async (plugin: OmpPlugin) => {
    const confirmed = await ensureLocalApi().dialogs.confirm(
      gt`Uninstall plugin "${{ name: plugin.name }}"?`,
      {
        variant: "destructive",
      },
    );
    if (!confirmed) return;
    setBusy(plugin.name);
    const result = await uninstall({
      ...base,
      input: { instanceId: target.instanceId, name: plugin.name },
    });
    setBusy(null);
    if (result._tag !== "Success") {
      reportAcpFailure(gt`Could not uninstall ${{ name: plugin.name }}`, result);
      return;
    }
    report(result.value.message);
    await plugins.reload();
  };

  return (
    <>
      <form
        className="flex items-center gap-2 pb-2"
        onSubmit={(event) => {
          event.preventDefault();
          void doInstall();
        }}
      >
        <Input
          size="sm"
          value={source}
          aria-label={gt`Plugin to install`}
          placeholder={gt`npm name, git URL or name@marketplace`}
          spellCheck={false}
          autoComplete="off"
          disabled={busy === "install"}
          onChange={(event) => setSource(event.target.value)}
        />
        <OmpInfo
          label={gt`About plugins`}
          text={gt`Plugins run code on your machine. Install only ones you trust.`}
        />
        <Button type="submit" size="sm" disabled={!INSTALL_SOURCE.test(trimmed) || busy !== null}>
          {busy === "install" ? <Spinner className="size-3.5" /> : <PlusIcon />}
          {gt`Install`}
        </Button>
      </form>
      <OmpLoadGate data={plugins.data} error={plugins.error} onRetry={() => void plugins.reload()}>
        {(data) => {
          const visible = data.plugins.filter(
            (plugin) => needle === "" || plugin.name.toLowerCase().includes(needle),
          );
          return visible.length === 0 ? (
            <OmpEmptyState
              icon={PackageIcon}
              text={data.plugins.length === 0 ? gt`No plugins installed.` : gt`No plugins match.`}
            />
          ) : (
            visible.map((plugin) => (
              <OmpRow
                key={plugin.name}
                label={plugin.name}
                info={plugin.description}
                dimmed={!plugin.enabled}
                detail={
                  <>
                    v{plugin.version}{" "}
                    <Badge size="sm" variant="outline">
                      {plugin.source}
                    </Badge>
                  </>
                }
                control={
                  <>
                    <OmpIconButton
                      label={gt`Upgrade`}
                      icon={ArrowUpCircleIcon}
                      busy={busy === plugin.name}
                      disabled={busy !== null}
                      onClick={() => void upgradeOne(plugin)}
                    />
                    <OmpIconButton
                      label={gt`Uninstall`}
                      icon={Trash2Icon}
                      disabled={busy !== null}
                      onClick={() => void remove(plugin)}
                    />
                    <Switch
                      size="sm"
                      aria-label={
                        plugin.enabled
                          ? gt`Disable ${{ name: plugin.name }}`
                          : gt`Enable ${{ name: plugin.name }}`
                      }
                      checked={plugin.enabled}
                      onCheckedChange={(checked) => void toggle(plugin, checked)}
                    />
                  </>
                }
              />
            ))
          );
        }}
      </OmpLoadGate>
    </>
  );
}

function DiscoveredTab(props: OmpPanelProps & { readonly query: string }) {
  const { target } = props;
  const gt = useGT();
  const m = useMessages();
  const items = useOmpItems(target);
  const setSource = useAtomCommand(serverEnvironment.setAcpRegistryExtensionSource, {
    reportFailure: false,
  });
  const [savingSource, setSavingSource] = useState<string | null>(null);

  const toggleSource = async (providerId: string, sourceName: string, enabled: boolean) => {
    if (target.projectId === null || savingSource !== null) return;
    if (!enabled) {
      const confirmed = await ensureLocalApi().dialogs.confirm(
        gt`Stop loading extensions from ${{ source: sourceName }}? New sessions start without them.`,
        { variant: "destructive" },
      );
      if (!confirmed) return;
    }
    setSavingSource(providerId);
    const result = await setSource({
      environmentId: target.environmentId,
      input: { instanceId: target.instanceId, projectId: target.projectId, providerId, enabled },
    });
    setSavingSource(null);
    if (result._tag !== "Success") {
      reportAcpFailure(gt`Could not update the source`, result);
      return;
    }
    await items.reload();
  };

  return (
    <OmpLoadGate data={items.items} error={items.error} onRetry={() => void items.reload()}>
      {(all) => {
        const groups = groupItemsByKind(all, props.query);
        const sources = groupItemsBySource(all);
        const searching = props.query.trim() !== "";
        return (
          <>
            {target.projectId === null || searching || sources.length === 0 ? null : (
              <section aria-label={gt`Sources`}>
                <OmpGroupTitle>{gt`Sources`}</OmpGroupTitle>
                {sources.map((group) => (
                  <OmpRow
                    key={group.providerId}
                    label={group.sourceName}
                    detail={gt`${{ active: group.active }} of ${{ total: group.total }} active`}
                    dimmed={!group.enabled}
                    control={
                      <Switch
                        size="sm"
                        aria-label={gt`Load extensions from ${{ source: group.sourceName }}`}
                        checked={group.enabled}
                        disabled={group.providerId === "native" || savingSource !== null}
                        onCheckedChange={(checked) =>
                          void toggleSource(group.providerId, group.sourceName, checked)
                        }
                      />
                    }
                  />
                ))}
              </section>
            )}
            {groups.length === 0 ? (
              <OmpEmptyState icon={BlocksIcon} text={gt`Nothing discovered.`} />
            ) : (
              groups.map((group) => (
                <section key={group.kind} aria-label={m(group.label)}>
                  <OmpGroupTitle>{m(group.label)}</OmpGroupTitle>
                  {group.items.map((item) => (
                    <OmpRow
                      key={item.id}
                      label={item.displayName}
                      info={
                        item.state === "shadowed" && item.shadowedBy !== undefined
                          ? gt`Shadowed by ${{ name: item.shadowedBy }}`
                          : item.description
                      }
                      detail={`${item.sourceName} · ${item.sourceLevel}`}
                      dimmed={item.state !== "active"}
                      icon={item.state === "shadowed" ? <ShieldAlertIcon /> : undefined}
                      control={
                        <Switch
                          size="sm"
                          aria-label={
                            item.state === "active"
                              ? gt`Disable ${{ name: item.displayName }}`
                              : gt`Enable ${{ name: item.displayName }}`
                          }
                          checked={item.state === "active"}
                          disabled={item.state === "shadowed"}
                          onCheckedChange={(checked) => void items.setEnabled(item, checked)}
                        />
                      }
                    />
                  ))}
                </section>
              ))
            )}
          </>
        );
      }}
    </OmpLoadGate>
  );
}

export function OmpPluginsPanel(props: OmpPanelProps) {
  const gt = useGT();
  const [tab, setTab] = useState<Tab>("plugins");
  const [query, setQuery] = useState("");
  return (
    <OmpPanelShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={gt`Plugins & extensions`}
      icon={PuzzleIcon}
      tabs={
        <OmpTabs
          label={gt`Plugins and extensions`}
          value={tab}
          onChange={(next) => {
            setTab(next);
            setQuery("");
          }}
          tabs={[
            { id: "plugins", label: gt`Plugins`, icon: PackageIcon },
            { id: "discovered", label: gt`Discovered`, icon: BlocksIcon },
          ]}
        />
      }
      search={{
        value: query,
        onChange: setQuery,
        placeholder: tab === "plugins" ? gt`Search plugins` : gt`Search extensions`,
      }}
    >
      {tab === "plugins" ? (
        <PluginsTab {...props} query={query} />
      ) : (
        <DiscoveredTab {...props} query={query} />
      )}
    </OmpPanelShell>
  );
}
