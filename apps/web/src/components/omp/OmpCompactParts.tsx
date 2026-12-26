import { InfoIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

/** A focusable info icon; the explanation lives in its tooltip. */
export function CompactInfoTip(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={props.label}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:size-8"
          />
        }
      >
        <InfoIcon className="size-3.5" aria-hidden />
      </TooltipTrigger>
      <TooltipPopup className="max-w-64">{props.children}</TooltipPopup>
    </Tooltip>
  );
}

/** An icon button with a tooltip and an accessible name. */
export function CompactIconButton({
  label,
  children,
  ...buttonProps
}: Omit<ComponentProps<typeof Button>, "aria-label"> & { readonly label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost-muted" size="icon-sm" aria-label={label} {...buttonProps} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  );
}

/** A short label with its info icon on the left and the control on the right. */
export function CompactRow(props: {
  readonly label: string;
  readonly info?: string;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={cn("flex min-h-9 items-center justify-between gap-3", props.className)}>
      <span className="flex min-w-0 items-center gap-1 text-sm">
        <span className="truncate">{props.label}</span>
        {props.info === undefined ? null : (
          <CompactInfoTip label={props.label}>{props.info}</CompactInfoTip>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-2">{props.children}</span>
    </div>
  );
}
