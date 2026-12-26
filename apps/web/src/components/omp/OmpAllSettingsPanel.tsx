import { useGT } from "gt-react";
import { SearchXIcon, SlidersHorizontalIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { OmpEmptyState, OmpLoadGate, OmpPanelShell } from "./OmpPanelShell";
import { OmpSettingRow } from "./OmpSettingControl";
import { OmpGroupTitle } from "./ompUi";
import { filterSettings, groupSettings, subgroupSettings } from "./ompSettings.logic";
import type { OmpPanelProps } from "./ompPanelTypes";
import { useOmpSettings } from "./useOmpSettings";

const MAX_SEARCH_RESULTS = 120;

export function OmpAllSettingsPanel(props: OmpPanelProps) {
  const gt = useGT();
  const state = useOmpSettings(props.target);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const searching = query.trim() !== "";

  const groups = state.settings === null ? [] : groupSettings(state.settings.values());
  const active = groups.find((group) => group.group === selected) ?? groups[0];

  return (
    <OmpPanelShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={gt`All settings`}
      icon={SlidersHorizontalIcon}
      className="h-[min(40rem,88dvh)] sm:max-w-4xl"
      search={{ value: query, onChange: setQuery, placeholder: gt`Search settings` }}
      aside={
        <nav
          aria-label={gt`Setting sections`}
          className="flex shrink-0 gap-1 overflow-x-auto px-6 pb-2 sm:w-52 sm:flex-col sm:overflow-y-auto sm:pe-0 sm:pb-4"
        >
          {groups.map((group) => (
            <button
              key={group.group}
              type="button"
              aria-current={!searching && active?.group === group.group ? "true" : undefined}
              className={cn(
                "flex min-h-9 shrink-0 items-center justify-between gap-2 rounded-md px-2.5 text-start text-sm capitalize text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-11",
                !searching && active?.group === group.group && "bg-accent text-accent-foreground",
              )}
              onClick={() => {
                setSelected(group.group);
                setQuery("");
              }}
            >
              <span className="truncate">{group.group}</span>
              <span className="text-xs tabular-nums opacity-60">{group.settings.length}</span>
            </button>
          ))}
        </nav>
      }
    >
      <OmpLoadGate data={state.settings} error={state.error} onRetry={() => void state.reload()}>
        {(settings) => {
          const results = searching
            ? filterSettings([...settings.values()], query).slice(0, MAX_SEARCH_RESULTS)
            : (active?.settings ?? []);
          if (results.length === 0) {
            return <OmpEmptyState icon={SearchXIcon} text={gt`No settings match.`} />;
          }
          return (
            <div className="min-w-0">
              {searching ? null : (
                <OmpGroupTitle>
                  <span className="capitalize">{active?.group}</span>
                </OmpGroupTitle>
              )}
              {subgroupSettings(results).map((subgroup) => (
                <section key={subgroup.path}>
                  {subgroup.heading === null ||
                  (!searching &&
                    subgroup.heading.toLowerCase() === active?.group.toLowerCase()) ? null : (
                    <h4 className="pt-3 text-2xs font-medium text-muted-foreground uppercase">
                      {subgroup.heading}
                    </h4>
                  )}
                  {subgroup.settings.map((setting) => (
                    <OmpSettingRow
                      key={setting.key}
                      setting={setting}
                      onChange={(value) => void state.set(setting.key, value)}
                    />
                  ))}
                </section>
              ))}
            </div>
          );
        }}
      </OmpLoadGate>
    </OmpPanelShell>
  );
}
