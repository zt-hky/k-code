import { lazy } from "react";

import type { OmpPanelId } from "./OmpMenu";
import type { OmpPanelProps } from "./ompPanelTypes";

const AccountsPanel = lazy(() =>
  import("./OmpAccountsPanel").then((module) => ({ default: module.OmpAccountsPanel })),
);
const McpPanel = lazy(() =>
  import("./OmpMcpPanel").then((module) => ({ default: module.OmpMcpPanel })),
);
const SkillsPanel = lazy(() =>
  import("./OmpSkillsPanel").then((module) => ({ default: module.OmpSkillsPanel })),
);
const ToolsPanel = lazy(() =>
  import("./OmpToolsPanel").then((module) => ({ default: module.OmpToolsPanel })),
);
const PluginsPanel = lazy(() =>
  import("./OmpPluginsPanel").then((module) => ({ default: module.OmpPluginsPanel })),
);
const ModelsPanel = lazy(() =>
  import("./OmpModelsPanel").then((module) => ({ default: module.OmpModelsPanel })),
);
const AgentsPanel = lazy(() =>
  import("./OmpAgentsPanel").then((module) => ({ default: module.OmpAgentsPanel })),
);
const AdvisorPanel = lazy(() =>
  import("./OmpAdvisorPanel").then((module) => ({ default: module.OmpAdvisorPanel })),
);
const SettingsPanel = lazy(() =>
  import("./OmpAllSettingsPanel").then((module) => ({ default: module.OmpAllSettingsPanel })),
);

/** Renders the popup for one menu entry; each popup's code loads when it is first opened. */
export function OmpPanelHost(
  props: OmpPanelProps & { readonly panel: Exclude<OmpPanelId, "compact"> },
) {
  const { panel, ...panelProps } = props;
  switch (panel) {
    case "accounts":
      return <AccountsPanel {...panelProps} />;
    case "mcp":
      return <McpPanel {...panelProps} />;
    case "skills":
      return <SkillsPanel {...panelProps} />;
    case "tools":
      return <ToolsPanel {...panelProps} />;
    case "plugins":
      return <PluginsPanel {...panelProps} />;
    case "models":
      return <ModelsPanel {...panelProps} />;
    case "agents":
      return <AgentsPanel {...panelProps} />;
    case "advisor":
      return <AdvisorPanel {...panelProps} />;
    case "settings":
      return <SettingsPanel {...panelProps} />;
  }
}
