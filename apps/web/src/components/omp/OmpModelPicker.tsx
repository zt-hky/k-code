import type { OmpModel } from "@t3tools/contracts/ompControl";
import { useGT } from "gt-react";
import { CheckIcon, ChevronsUpDownIcon, SearchIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { filterModels, findModel, groupModelsByProvider } from "./ompModels.logic";

const MAX_LISTED = 120;

/** A searchable model list in a popover; picking one calls `onSelect`, clearing calls it with null. */
export function OmpModelPicker(props: {
  readonly models: ReadonlyArray<OmpModel>;
  readonly value: string | null;
  readonly onSelect: (selector: string | null) => void;
  readonly placeholder: string;
  readonly label: string;
  readonly className?: string;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const matches = filterModels(props.models, query);
  const shown = matches.slice(0, MAX_LISTED);
  const current = props.value === null ? null : findModel(props.models, props.value);
  const text = props.value === null ? props.placeholder : (current?.name ?? props.value);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger
        render={
          <Button
            size="xs"
            variant="outline"
            aria-label={`${props.label}: ${text}`}
            className={cn("max-w-48 justify-between", props.className)}
          />
        }
      >
        <span className={cn("min-w-0 truncate", props.value === null && "text-muted-foreground")}>
          {text}
        </span>
        <ChevronsUpDownIcon className="opacity-60" />
      </PopoverTrigger>
      <PopoverPopup width="md" align="end" padding="compact">
        <div className="grid gap-2">
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              size="sm"
              type="search"
              autoFocus
              aria-label={gt`Search models`}
              placeholder={gt`Search models`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </InputGroup>
          <div className="max-h-64 overflow-y-auto" role="listbox" aria-label={gt`Models`}>
            {props.value !== null ? (
              <button
                type="button"
                className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-start text-sm text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onClick={() => {
                  props.onSelect(null);
                  setOpen(false);
                }}
              >
                <XIcon className="size-3.5" />
                {gt`Clear`}
              </button>
            ) : null}
            {groupModelsByProvider(shown).map((group) => (
              <div key={group.providerId}>
                <div className="px-2 pt-2 pb-0.5 text-xs font-medium text-muted-foreground">
                  {group.providerId}
                </div>
                {group.models.map((model) => (
                  <button
                    key={model.selector}
                    type="button"
                    role="option"
                    aria-selected={model.selector === props.value}
                    className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-start text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() => {
                      props.onSelect(model.selector);
                      setOpen(false);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{model.name}</span>
                    {model.selector === props.value ? <CheckIcon className="size-3.5" /> : null}
                  </button>
                ))}
              </div>
            ))}
            {matches.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                {gt`No models match.`}
              </p>
            ) : null}
            {matches.length > MAX_LISTED ? (
              <p className="px-2 py-2 text-center text-xs text-muted-foreground">
                {gt`Search to narrow ${{ count: matches.length }} models.`}
              </p>
            ) : null}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
