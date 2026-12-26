import { msg } from "gt-react";
import {
  BookOpenIcon,
  BotIcon,
  BrainIcon,
  CpuIcon,
  FoldVerticalIcon,
  PlugZapIcon,
  PuzzleIcon,
  SlidersHorizontalIcon,
  UsersRoundIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react";

import type { OmpMenuTarget, OmpPanelId } from "./OmpMenu";

interface OmpPanelEntry {
  readonly id: OmpPanelId;
  readonly label: string;
  readonly icon: LucideIcon;
  /** Entries of one group sit between two separators in the menu. */
  readonly group: number;
  /** The provider capability (or open thread) the panel cannot work without. */
  readonly needs: "hasThread" | "mcpManagement" | "agentControl" | null;
}

const PANELS: ReadonlyArray<OmpPanelEntry> = [
  { id: "accounts", label: msg("Accounts"), icon: UsersRoundIcon, group: 0, needs: null },
  { id: "compact", label: msg("Compact"), icon: FoldVerticalIcon, group: 0, needs: "hasThread" },
  { id: "mcp", label: msg("MCP servers"), icon: PlugZapIcon, group: 1, needs: "mcpManagement" },
  { id: "skills", label: msg("Skills"), icon: BookOpenIcon, group: 1, needs: "agentControl" },
  { id: "tools", label: msg("Tools"), icon: WrenchIcon, group: 1, needs: "agentControl" },
  {
    id: "plugins",
    label: msg("Plugins & extensions"),
    icon: PuzzleIcon,
    group: 1,
    needs: "agentControl",
  },
  { id: "models", label: msg("Models & roles"), icon: CpuIcon, group: 2, needs: "agentControl" },
  { id: "agents", label: msg("Agents"), icon: BotIcon, group: 2, needs: "agentControl" },
  {
    id: "advisor",
    label: msg("Advisor & memory"),
    icon: BrainIcon,
    group: 2,
    needs: "agentControl",
  },
  {
    id: "settings",
    label: msg("All settings"),
    icon: SlidersHorizontalIcon,
    group: 3,
    needs: "agentControl",
  },
];

/** The popups the connected provider can serve, in menu order. */
export function ompPanelsFor(
  target: Pick<OmpMenuTarget, "hasThread" | "mcpManagement" | "agentControl">,
): ReadonlyArray<OmpPanelEntry> {
  return PANELS.filter((panel) => panel.needs === null || target[panel.needs]);
}
