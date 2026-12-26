import { useDebouncedValue } from "@tanstack/react-pacer";
import type { AcpRegistryExtension } from "@t3tools/contracts/acpRegistry";
import { useGT } from "gt-react";
import {
  AtSignIcon,
  BookOpenIcon,
  DownloadIcon,
  GlobeIcon,
  PackageSearchIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";

import { reportAcpFailure } from "../../hooks/useAcpNativeSessions";
import { ensureLocalApi } from "../../localApi";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { OmpEmptyState, OmpLoadGate, OmpPanelShell } from "./OmpPanelShell";
import { OmpIconButton, OmpRow, OmpTabs } from "./ompUi";
import { filterSkills, skillMention, skillName } from "./ompSkills.logic";
import type { OmpPanelProps } from "./ompPanelTypes";
import { useOmpItems } from "./useOmpItems";
import { useOmpResource } from "./useOmpResource";

type Tab = "installed" | "registry";

function RegistryList(
  props: OmpPanelProps & {
    readonly query: string;
    readonly installed: ReadonlySet<string>;
    readonly onInstalledChange: () => void;
  },
) {
  const { target } = props;
  const gt = useGT();
  const search = useAtomCommand(serverEnvironment.searchOmpSkills, { reportFailure: false });
  const install = useAtomCommand(serverEnvironment.installOmpSkill, { reportFailure: false });
  const uninstall = useAtomCommand(serverEnvironment.uninstallOmpSkill, { reportFailure: false });
  const [debounced] = useDebouncedValue(props.query, { wait: 350 });
  const [busy, setBusy] = useState<string | null>(null);
  const results = useOmpResource(
    () =>
      search({
        environmentId: target.environmentId,
        input: { instanceId: target.instanceId, query: debounced.trim() },
      }),
    { loadKey: `${target.environmentId}:${target.instanceId}:${debounced.trim()}` },
  );

  const change = async (name: string, installing: boolean) => {
    if (!installing) {
      const confirmed = await ensureLocalApi().dialogs.confirm(gt`Uninstall skill "${{ name }}"?`, {
        variant: "destructive",
      });
      if (!confirmed) return;
    }
    setBusy(name);
    const input = {
      environmentId: target.environmentId,
      input: { instanceId: target.instanceId, name },
    };
    const result = await (installing ? install(input) : uninstall(input));
    setBusy(null);
    if (result._tag !== "Success") {
      reportAcpFailure(
        installing ? gt`Could not install ${{ name }}` : gt`Could not uninstall ${{ name }}`,
        result,
      );
      return;
    }
    toastManager.add({ type: "success", title: result.value.message });
    props.onInstalledChange();
  };

  return (
    <OmpLoadGate data={results.data} error={results.error} onRetry={() => void results.reload()}>
      {(data) =>
        data.skills.length === 0 ? (
          <OmpEmptyState icon={PackageSearchIcon} text={gt`No skills found.`} />
        ) : (
          data.skills.map((skill) => {
            const isInstalled = props.installed.has(skill.name);
            return (
              <OmpRow
                key={skill.name}
                label={skill.name}
                info={skill.description}
                detail={skill.description}
                icon={<GlobeIcon />}
                control={
                  <OmpIconButton
                    label={isInstalled ? gt`Uninstall` : gt`Install`}
                    icon={isInstalled ? Trash2Icon : DownloadIcon}
                    busy={busy === skill.name}
                    disabled={busy !== null}
                    onClick={() => void change(skill.name, !isInstalled)}
                  />
                }
              />
            );
          })
        )
      }
    </OmpLoadGate>
  );
}

export function OmpSkillsPanel(props: OmpPanelProps) {
  const gt = useGT();
  const items = useOmpItems(props.target);
  const [tab, setTab] = useState<Tab>("installed");
  const [query, setQuery] = useState("");
  const skills = (items.items ?? []).filter((item) => item.kind === "skill");
  const installedNames = new Set(skills.map(skillName));
  const visible = filterSkills(skills, query);

  const use = (skill: AcpRegistryExtension) => {
    props.onPromptEdit((prompt) => `${prompt}${skillMention(prompt, skillName(skill))}`);
    props.onOpenChange(false);
  };

  return (
    <OmpPanelShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={gt`Skills`}
      icon={BookOpenIcon}
      tabs={
        <OmpTabs
          label={gt`Skills`}
          value={tab}
          onChange={(next) => {
            setTab(next);
            setQuery("");
          }}
          tabs={[
            { id: "installed", label: gt`Installed`, icon: BookOpenIcon },
            { id: "registry", label: gt`Browse`, icon: PackageSearchIcon },
          ]}
        />
      }
      search={{
        value: query,
        onChange: setQuery,
        placeholder: tab === "installed" ? gt`Search installed skills` : gt`Search the registry`,
      }}
    >
      {tab === "registry" ? (
        <RegistryList
          {...props}
          query={query}
          installed={installedNames}
          onInstalledChange={() => void items.reload()}
        />
      ) : (
        <OmpLoadGate data={items.items} error={items.error} onRetry={() => void items.reload()}>
          {() =>
            visible.length === 0 ? (
              <OmpEmptyState
                icon={BookOpenIcon}
                text={skills.length === 0 ? gt`No skills installed.` : gt`No skills match.`}
                action={
                  skills.length === 0 ? (
                    <OmpIconButton
                      label={gt`Browse the registry`}
                      icon={PackageSearchIcon}
                      onClick={() => setTab("registry")}
                    />
                  ) : undefined
                }
              />
            ) : (
              visible.map((skill) => (
                <OmpRow
                  key={skill.id}
                  label={skill.displayName}
                  info={skill.description}
                  detail={`${skill.sourceName} · ${skill.sourceLevel}`}
                  dimmed={skill.state !== "active"}
                  control={
                    <>
                      <OmpIconButton
                        label={gt`Use in message`}
                        icon={AtSignIcon}
                        disabled={skill.state !== "active"}
                        onClick={() => use(skill)}
                      />
                      <Switch
                        size="sm"
                        aria-label={
                          skill.state === "active"
                            ? gt`Disable ${{ name: skill.displayName }}`
                            : gt`Enable ${{ name: skill.displayName }}`
                        }
                        checked={skill.state === "active"}
                        onCheckedChange={(checked) => void items.setEnabled(skill, checked)}
                      />
                    </>
                  }
                />
              ))
            )
          }
        </OmpLoadGate>
      )}
    </OmpPanelShell>
  );
}
