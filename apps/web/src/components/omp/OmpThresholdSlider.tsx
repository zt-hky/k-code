import {
  clampOmpThresholdPercent,
  clampOmpThresholdTokens,
  formatOmpTokens,
  ompThresholdPercentOf,
  ompThresholdStep,
  ompThresholdTokensOf,
  parseOmpThresholdInput,
  snapOmpThresholdTokens,
} from "@t3tools/client-runtime/ompCompaction";
import { T, useGT } from "gt-react";
import { useState, type KeyboardEvent, type PointerEvent } from "react";

import { cn } from "~/lib/utils";
import { Input } from "../ui/input";

export type OmpThresholdUnit = "tokens" | "percent";

export interface OmpThresholdChange {
  readonly tokens: number;
  readonly percent: number;
  /** What the user moved, so the caller can store it the same way. */
  readonly unit: OmpThresholdUnit;
}

const SNAP_MARKS = [25, 50, 75, 90] as const;

/**
 * One bar as long as the model's context window. The handle is the trigger; the filled part is what
 * a thread has used. Drags and keys preview live, and the change is committed on release.
 */
export function OmpThresholdSlider(props: {
  readonly window: number | null;
  readonly used?: number | null;
  /** The trigger in tokens; null when none applies. */
  readonly value: number | null;
  /** How a drag is stored. */
  readonly unit: OmpThresholdUnit;
  readonly disabled?: boolean;
  readonly label: string;
  readonly onCommit: (change: OmpThresholdChange) => void;
}) {
  const { window, value, unit, disabled = false } = props;
  const gt = useGT();
  const describe = (tokens: number, size: number) => {
    const percentValue = ompThresholdPercentOf(tokens, size);
    const percent = percentValue >= 10 ? Math.round(percentValue) : percentValue.toFixed(1);
    return gt`${{ tokens: formatOmpTokens(tokens) }} tokens · ${{ percent }}%`;
  };
  const [draft, setDraft] = useState<number | null>(null);
  const [typed, setTyped] = useState<{
    readonly field: OmpThresholdUnit;
    readonly text: string;
  } | null>(null);
  const [engaged, setEngaged] = useState(false);
  const shown = draft ?? value;
  const known = window !== null && window > 0;

  const commit = (tokens: number, via: OmpThresholdUnit) => {
    if (!known) {
      props.onCommit({ tokens: Math.max(1, Math.round(tokens)), percent: 0, unit: "tokens" });
      return;
    }
    const clamped = clampOmpThresholdTokens(tokens, window);
    props.onCommit({
      tokens: clamped,
      percent: clampOmpThresholdPercent(ompThresholdPercentOf(clamped, window)),
      unit: via,
    });
  };

  const fromPointer = (event: PointerEvent<HTMLElement>) => {
    if (!known) return null;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    return snapOmpThresholdTokens(ratio * window, window);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!known || disabled) return;
    const step = ompThresholdStep(window);
    const current = shown ?? Math.floor(window / 2);
    const big = event.shiftKey ? 10 : 1;
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") next = current + step * big;
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = current - step * big;
    else if (event.key === "PageUp") next = current + step * 10;
    else if (event.key === "PageDown") next = current - step * 10;
    else if (event.key === "Home") next = ompThresholdTokensOf(1, window);
    else if (event.key === "End") next = ompThresholdTokensOf(99, window);
    if (next === null) return;
    event.preventDefault();
    setDraft(clampOmpThresholdTokens(next, window));
  };

  const finishDraft = () => {
    if (draft !== null && draft !== value) commit(draft, unit);
    setDraft(null);
  };

  const submitTyped = () => {
    if (typed === null) return;
    const parsed = parseOmpThresholdInput(
      typed.field === "percent" && !typed.text.includes("%") ? `${typed.text}%` : typed.text,
    );
    setTyped(null);
    if (parsed === null) return;
    if (parsed.unit === "percent") {
      if (!known) return;
      commit(ompThresholdTokensOf(clampOmpThresholdPercent(parsed.value), window), "percent");
    } else {
      commit(parsed.value, "tokens");
    }
  };

  const position = known && shown !== null ? (shown / window) * 100 : null;
  const usedPercent =
    known && props.used != null ? Math.min(100, (props.used / window) * 100) : null;
  const tokensText =
    typed?.field === "tokens" ? typed.text : shown === null ? "" : formatOmpTokens(shown);
  const percentText =
    typed?.field === "percent"
      ? typed.text
      : known && shown !== null
        ? `${Math.round(ompThresholdPercentOf(shown, window) * 10) / 10}`
        : "";

  return (
    <div className={cn("flex flex-col gap-3", disabled && "opacity-60")}>
      {known ? (
        <div className="px-2.5 pt-7 pb-1">
          <div
            data-slot="omp-threshold-track"
            className="relative h-2 touch-none rounded-full bg-muted-foreground/20 pointer-coarse:h-3"
            onPointerDown={(event) => {
              if (disabled) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              const next = fromPointer(event);
              if (next !== null) setDraft(next);
              setEngaged(true);
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const next = fromPointer(event);
              if (next !== null) setDraft(next);
            }}
            onPointerUp={(event) => {
              event.currentTarget.releasePointerCapture(event.pointerId);
              setEngaged(false);
              finishDraft();
            }}
            onPointerCancel={() => {
              setEngaged(false);
              setDraft(null);
            }}
          >
            {position !== null ? (
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 rounded-full bg-primary/25"
                style={{ width: `${position}%` }}
              />
            ) : null}
            {usedPercent !== null ? (
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground/70"
                style={{ width: `${usedPercent}%` }}
              />
            ) : null}
            {SNAP_MARKS.map((mark) => (
              <span
                key={mark}
                aria-hidden
                className="absolute top-full mt-1 h-1 w-px -translate-x-1/2 bg-muted-foreground/40"
                style={{ left: `${mark}%` }}
              />
            ))}
            {position !== null ? (
              <span
                role="slider"
                tabIndex={disabled ? -1 : 0}
                aria-label={props.label}
                aria-orientation="horizontal"
                aria-disabled={disabled}
                aria-valuemin={ompThresholdTokensOf(1, window)}
                aria-valuemax={ompThresholdTokensOf(99, window)}
                aria-valuenow={shown ?? 0}
                aria-valuetext={describe(shown ?? 0, window)}
                className="group absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-full border-2 border-primary bg-background shadow-sm outline-none after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:cursor-grabbing pointer-coarse:size-6"
                style={{ left: `${position}%` }}
                onFocus={() => setEngaged(true)}
                onBlur={() => {
                  setEngaged(false);
                  finishDraft();
                }}
                onKeyDown={onKeyDown}
                onKeyUp={(event) => {
                  if (event.key.startsWith("Arrow") || event.key.startsWith("Page")) finishDraft();
                  else if (event.key === "Home" || event.key === "End") finishDraft();
                }}
                onPointerEnter={() => setEngaged(true)}
                onPointerLeave={() => setEngaged(draft !== null)}
              >
                <span
                  aria-hidden
                  className={cn(
                    "pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 rounded-md bg-popover px-2 py-1 text-xs whitespace-nowrap text-popover-foreground tabular-nums shadow-md/10 ring-1 ring-border transition-opacity motion-reduce:transition-none",
                    engaged ? "opacity-100" : "opacity-0",
                  )}
                >
                  {describe(shown ?? 0, window)}
                </span>
              </span>
            ) : null}
          </div>
          <div className="mt-2 flex justify-between text-muted-foreground text-xs tabular-nums">
            <span>0</span>
            <span>{formatOmpTokens(window)}</span>
          </div>
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <Input
          size="compact"
          className="w-24"
          font="mono"
          inputMode="text"
          aria-label={gt`${{ label: props.label }}: tokens`}
          placeholder="300k"
          disabled={disabled}
          value={tokensText}
          onFocus={() => setTyped({ field: "tokens", text: tokensText })}
          onChange={(event) => setTyped({ field: "tokens", text: event.target.value })}
          onBlur={submitTyped}
          onKeyDown={(event) => {
            if (event.key === "Enter") submitTyped();
            if (event.key === "Escape") setTyped(null);
          }}
        />
        <span className="text-muted-foreground text-xs">
          <T>tokens</T>
        </span>
        {known ? (
          <>
            <Input
              size="compact"
              className="w-16"
              font="mono"
              inputMode="decimal"
              aria-label={gt`${{ label: props.label }}: percent of the window`}
              placeholder="30"
              disabled={disabled}
              value={percentText}
              onFocus={() => setTyped({ field: "percent", text: percentText })}
              onChange={(event) => setTyped({ field: "percent", text: event.target.value })}
              onBlur={submitTyped}
              onKeyDown={(event) => {
                if (event.key === "Enter") submitTyped();
                if (event.key === "Escape") setTyped(null);
              }}
            />
            <span className="text-muted-foreground text-xs">%</span>
          </>
        ) : null}
      </div>
    </div>
  );
}
