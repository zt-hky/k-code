import { useGT } from "gt-react";
import { AlertCircleIcon, RefreshCwIcon, SearchIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Skeleton } from "../ui/skeleton";
import { OmpInfo } from "./ompUi";

/**
 * The menu item that opened a popup is gone by the time it closes, and the composer may have
 * remounted its controls since, so focus goes to the menu button that is showing now.
 */
function returnFocus(): HTMLElement | boolean {
  const active = document.activeElement;
  // Something else already took focus, such as the composer after inserting a skill.
  if (active !== null && active !== document.body && active.closest('[role="dialog"]') === null) {
    return false;
  }
  const button = Array.from(document.querySelectorAll<HTMLElement>("[data-omp-menu-trigger]")).find(
    (element) => element.checkVisibility({ visibilityProperty: true }),
  );
  return button ?? document.querySelector<HTMLElement>('[data-testid="composer-editor"]') ?? true;
}

/** The one dialog every Oh My Pi popup uses: title, optional search, scrolling body. */
export function OmpPanelShell(props: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly icon: LucideIcon;
  /** Shown beside the title; null when the popup changes nothing in omp's configuration. */
  readonly note?: string | null;
  readonly search?: {
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly placeholder: string;
  };
  /** Icon buttons on the title row. */
  readonly actions?: ReactNode;
  /** Tabs under the title row. */
  readonly tabs?: ReactNode;
  /** A side column with its own scroll, beside the body; above it on narrow screens. */
  readonly aside?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  const gt = useGT();
  const Icon = props.icon;
  const note =
    props.note === undefined
      ? gt`Changes also apply to omp in your terminal; new sessions pick them up.`
      : props.note;
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPopup
        className={cn("max-h-[min(40rem,88dvh)] sm:max-w-2xl", props.className)}
        finalFocus={returnFocus}
      >
        <DialogHeader>
          <div className="flex min-w-0 items-center gap-2 pe-8">
            <Icon className="size-5 shrink-0 text-muted-foreground" />
            <DialogTitle>{props.title}</DialogTitle>
            {note === null ? null : <OmpInfo text={note} label={gt`About these changes`} />}
            {props.actions !== undefined ? (
              <div className="ms-auto flex shrink-0 items-center gap-0.5">{props.actions}</div>
            ) : null}
          </div>
          {props.tabs}
          {props.search !== undefined ? (
            <InputGroup>
              <InputGroupAddon>
                <SearchIcon />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                size="sm"
                aria-label={props.search.placeholder}
                placeholder={props.search.placeholder}
                value={props.search.value}
                onChange={(event) => props.search?.onChange(event.target.value)}
              />
            </InputGroup>
          ) : null}
        </DialogHeader>
        {props.aside === undefined ? (
          <DialogPanel>{props.children}</DialogPanel>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
            {props.aside}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <DialogPanel>{props.children}</DialogPanel>
            </div>
          </div>
        )}
      </DialogPopup>
    </Dialog>
  );
}

function OmpSkeletonRows(props: { readonly rows?: number }) {
  return (
    <div className="grid gap-3 py-2" aria-hidden>
      {Array.from({ length: props.rows ?? 6 }, (_, index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton className="size-6" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-5 w-9" />
        </div>
      ))}
    </div>
  );
}

/** Skeleton while the first load runs, an error with retry if it failed, else the loaded body. */
export function OmpLoadGate<T>(props: {
  readonly data: T | null;
  readonly error: string | null;
  readonly onRetry: () => void;
  readonly children: (data: T) => ReactNode;
}) {
  if (props.data !== null) return props.children(props.data);
  if (props.error !== null) return <OmpErrorState message={props.error} onRetry={props.onRetry} />;
  return <OmpSkeletonRows />;
}

function OmpErrorState(props: { readonly message: string; readonly onRetry: () => void }) {
  const gt = useGT();
  return (
    <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center">
      <AlertCircleIcon className="size-6 text-destructive-foreground" />
      <p className="max-w-sm text-sm text-muted-foreground wrap-anywhere">{props.message}</p>
      <Button size="sm" variant="outline" onClick={props.onRetry}>
        <RefreshCwIcon />
        {gt`Retry`}
      </Button>
    </div>
  );
}

export function OmpEmptyState(props: {
  readonly icon: LucideIcon;
  readonly text: string;
  readonly action?: ReactNode;
}) {
  const Icon = props.icon;
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <Icon className="size-6 text-muted-foreground" />
      <p className="text-sm text-muted-foreground">{props.text}</p>
      {props.action}
    </div>
  );
}
