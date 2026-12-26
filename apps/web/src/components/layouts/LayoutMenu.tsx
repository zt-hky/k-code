import { listLayouts } from "@t3tools/client-runtime/layouts";
import { useAtomValue } from "@effect/atom-react";
import { LAYOUT_KEYBINDING_COMMANDS } from "@t3tools/contracts/keybindings";
import { useGT, useMessages } from "gt-react";
import { LayoutDashboardIcon } from "lucide-react";

import { useClientSettings } from "~/hooks/useSettings";
import { shortcutLabelForCommand } from "~/keybindings";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { primaryServerKeybindingsAtom } from "~/state/server";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Toggle } from "../ui/toggle";
import {
  deleteLayout,
  pickLayout,
  saveLayoutDialogOpenAtom,
  stopUsingLayout,
  toggleStatusBar,
  toggleStatusBarItem,
} from "./layoutActions";
import { useLayoutName } from "./layoutNames";
import { LayoutSchematic } from "./LayoutSchematic";
import { STATUS_BAR_ITEMS } from "./statusBarItems";

export function LayoutMenu() {
  const gt = useGT();
  const m = useMessages();
  const layoutName = useLayoutName();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const saved = useClientSettings((settings) => settings.savedLayouts);
  const activeId = useClientSettings((settings) => settings.activeLayoutId);
  const statusBarVisible = useClientSettings((settings) => settings.statusBarVisible);
  const hiddenItemIds = useClientSettings((settings) => settings.hiddenStatusBarItemIds);

  return (
    <Menu>
      <SharedTooltipTrigger
        render={<span className="flex shrink-0 max-md:hidden" />}
        label={gt`Layouts`}
        side="bottom"
      >
        <MenuTrigger
          render={
            <Toggle
              className="shrink-0 [-webkit-app-region:no-drag]"
              pressed={false}
              aria-label={gt`Layouts`}
              variant="ghost"
              size="sm"
            />
          }
        >
          <LayoutDashboardIcon className="size-4" />
        </MenuTrigger>
      </SharedTooltipTrigger>
      <MenuPopup align="end" className="min-w-60">
        {listLayouts(saved).map((layout, index) => {
          const command = LAYOUT_KEYBINDING_COMMANDS[index];
          const shortcut = command ? shortcutLabelForCommand(keybindings, command) : null;
          return (
            <MenuCheckboxItem
              key={layout.id}
              checked={layout.id === activeId}
              closeOnClick
              onClick={() => pickLayout(layout.id)}
            >
              <span className="flex min-w-0 items-center gap-2">
                <LayoutSchematic layout={layout} />
                <span className="min-w-0 truncate">{layoutName(layout)}</span>
                {shortcut ? <MenuShortcut>{shortcut}</MenuShortcut> : null}
              </span>
            </MenuCheckboxItem>
          );
        })}
        <MenuSeparator />
        <MenuItem onClick={() => appAtomRegistry.set(saveLayoutDialogOpenAtom, true)}>
          {gt`Save current layout…`}
        </MenuItem>
        {saved.length === 0 ? null : (
          <MenuSub>
            <MenuSubTrigger>{gt`Delete`}</MenuSubTrigger>
            <MenuSubPopup>
              {saved.map((layout) => (
                <MenuItem
                  key={layout.id}
                  variant="destructive"
                  onClick={() => deleteLayout(layout.id)}
                >
                  {layout.name}
                </MenuItem>
              ))}
            </MenuSubPopup>
          </MenuSub>
        )}
        {activeId === null ? null : (
          <MenuItem onClick={stopUsingLayout}>{gt`Stop using layout`}</MenuItem>
        )}
        <MenuSeparator />
        <MenuCheckboxItem checked={statusBarVisible} onCheckedChange={toggleStatusBar}>
          {gt`Status bar`}
        </MenuCheckboxItem>
        <MenuSub>
          <MenuSubTrigger>{gt`Status bar items`}</MenuSubTrigger>
          <MenuSubPopup>
            {STATUS_BAR_ITEMS.map((item) => (
              <MenuCheckboxItem
                key={item.id}
                checked={!hiddenItemIds.includes(item.id)}
                onCheckedChange={() => toggleStatusBarItem(item.id)}
              >
                {m(item.label)}
              </MenuCheckboxItem>
            ))}
          </MenuSubPopup>
        </MenuSub>
      </MenuPopup>
    </Menu>
  );
}
