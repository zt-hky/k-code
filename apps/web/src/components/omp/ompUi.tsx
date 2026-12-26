import { useGT } from "gt-react";
import { ChevronRightIcon, InfoIcon, type LucideIcon } from "lucide-react";
import { useState, type ComponentProps, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Spinner } from "../ui/spinner";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

/** A small info button: hover or focus shows the text, a tap opens it on touch. */
export function OmpInfo(props: { readonly text: ReactNode; readonly label?: string }) {
  const gt = useGT();
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={200}
        render={
          <Button
            size="icon-xs"
            variant="ghost-muted"
            className="-my-1"
            aria-label={props.label ?? gt`More information`}
          />
        }
      >
        <InfoIcon />
      </PopoverTrigger>
      <PopoverPopup tooltipStyle side="top" className="max-w-72">
        <div className="px-0.5 py-1 text-xs leading-relaxed">{props.text}</div>
      </PopoverPopup>
    </Popover>
  );
}

/** An icon-only button with its name in a tooltip and as the accessible label. */
export function OmpIconButton({
  label,
  icon: Icon,
  busy,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "children" | "aria-label"> & {
  readonly label: string;
  readonly icon: LucideIcon;
  readonly busy?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={label}
            className={cn("shrink-0", className)}
            {...props}
          />
        }
      >
        {busy ? <Spinner className="size-3.5" /> : <Icon className="size-4" />}
      </TooltipTrigger>
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  );
}

/** One row of a popup: a short label, an optional info icon, and its control on the right. */
export function OmpRow(props: {
  readonly label: ReactNode;
  readonly info?: ReactNode;
  readonly icon?: ReactNode;
  readonly detail?: ReactNode;
  readonly control?: ReactNode;
  readonly dimmed?: boolean;
  readonly className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-11 min-w-0 items-center gap-3 py-1.5 sm:min-h-10",
        props.dimmed && "opacity-60",
        props.className,
      )}
    >
      {props.icon !== undefined ? (
        <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-4">
          {props.icon}
        </span>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1">
          <span className="min-w-0 truncate text-sm text-foreground">{props.label}</span>
          {props.info !== undefined ? <OmpInfo text={props.info} /> : null}
        </span>
        {props.detail !== undefined ? (
          <span className="min-w-0 truncate text-xs text-muted-foreground">{props.detail}</span>
        ) : null}
      </div>
      {props.control !== undefined ? (
        <div className="flex shrink-0 items-center gap-1">{props.control}</div>
      ) : null}
    </div>
  );
}

/** Icon-and-label tabs for the header of a popup. */
export function OmpTabs<T extends string>(props: {
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly label: string;
  readonly tabs: ReadonlyArray<{
    readonly id: T;
    readonly label: string;
    readonly icon: LucideIcon;
  }>;
}) {
  return (
    <ToggleGroup
      aria-label={props.label}
      variant="segmented"
      className="w-full *:flex-1"
      value={[props.value]}
      onValueChange={(next) => {
        const tab = props.tabs.find((entry) => entry.id === next[0]);
        if (tab !== undefined) props.onChange(tab.id);
      }}
    >
      {props.tabs.map((tab) => (
        <Toggle key={tab.id} value={tab.id}>
          <tab.icon />
          {tab.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

/** Rarely changed rows, folded away until asked for. */
export function OmpAdvanced(props: { readonly label?: string; readonly children: ReactNode }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex min-h-9 w-full items-center gap-1.5 rounded-md text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <ChevronRightIcon
          className={cn(
            "size-4 transition-transform motion-reduce:transition-none",
            open && "rotate-90",
          )}
        />
        {props.label ?? gt`Advanced`}
      </CollapsibleTrigger>
      <CollapsiblePanel>{props.children}</CollapsiblePanel>
    </Collapsible>
  );
}

/** A section title inside a popup body. */
export function OmpGroupTitle(props: {
  readonly children: ReactNode;
  readonly trailing?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 pt-3 pb-0.5 first:pt-0">
      <h3 className="text-xs font-medium text-muted-foreground">{props.children}</h3>
      {props.trailing}
    </div>
  );
}
