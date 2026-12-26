import { useGT, useMessages } from "gt-react";

import { useClientSettings } from "~/hooks/useSettings";
import { readLocalApi } from "~/localApi";
import { toggleStatusBarItem } from "./layoutActions";
import { STATUS_BAR_ITEMS, type StatusBarItemProps } from "./statusBarItems";

/** One line under the chat and terminal. Each item subscribes to its own data. */
export function StatusBar(props: StatusBarItemProps) {
  const visible = useClientSettings((settings) => settings.statusBarVisible);
  return visible ? <StatusBarLine {...props} /> : null;
}

function StatusBarLine(props: StatusBarItemProps) {
  const gt = useGT();
  const m = useMessages();
  const hidden = useClientSettings((settings) => settings.hiddenStatusBarItemIds);
  const chooseItems = async (position: { x: number; y: number }) => {
    const id = await readLocalApi()?.contextMenu.show(
      STATUS_BAR_ITEMS.map((item) => ({
        id: item.id,
        label: m(item.label),
        checked: !hidden.includes(item.id),
      })),
      position,
    );
    if (id) toggleStatusBarItem(id);
  };
  return (
    <div
      role="group"
      aria-label={gt`Status bar`}
      data-status-bar
      className="flex h-6.5 shrink-0 items-center gap-4 overflow-hidden border-t border-border/60 px-3 text-xs whitespace-nowrap text-muted-foreground max-md:hidden"
      onContextMenu={(event) => {
        event.preventDefault();
        void chooseItems({ x: event.clientX, y: event.clientY });
      }}
    >
      {STATUS_BAR_ITEMS.map(({ id, Component }) =>
        hidden.includes(id) ? null : <Component key={`${id}:${props.threadKey}`} {...props} />,
      )}
    </div>
  );
}
