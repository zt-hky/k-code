import { toServerClock } from "@t3tools/client-runtime/clock";
import {
  tallyTotal,
  windowsTimes,
  type RunScopeStats,
  type RunWindow,
  type TokenTally,
  type WindowTimes,
} from "@t3tools/client-runtime/runStats";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { formatTokens } from "@t3tools/shared/usageFormat";
import { useGT, useLocale, useMessages } from "gt-react";

import { cn } from "~/lib/utils";
import { tickTextContent } from "~/lib/tickTextContent";
import { formatElapsedSeconds } from "./AgentElapsed";

/** A duration over the run's windows that ticks in place while any of them is open. */
export function RunDuration(props: {
  readonly environmentId: EnvironmentId;
  readonly windows: ReadonlyArray<RunWindow>;
  readonly measure?: keyof WindowTimes;
  readonly className?: string;
}) {
  const m = useMessages();
  const { environmentId, windows, measure = "activeMs" } = props;
  const live = windows.some((window) => window.endMs === null);
  return (
    <span
      className={cn("tabular-nums", props.className)}
      ref={tickTextContent((nowMs) => {
        const times = windowsTimes(windows, toServerClock(environmentId, nowMs));
        return formatElapsedSeconds(times[measure] / 1000, m);
      }, live)}
    />
  );
}

export function useTokenFormat(): (value: number | undefined) => string {
  const locale = useLocale();
  return (value) => (value === undefined ? "–" : formatTokens(value, locale));
}

interface TokenSegment {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly color: string;
}

// The context breakdown's tones, so token kinds read alike in both bars.
const tone = (lightness: "a" | "b" | "y", hue: number) =>
  `oklch(var(--context-segment-l-${lightness}) 0.16 ${hue})`;

/** The scope's tokens split by kind; the parts add up to the total. */
function useTokenSegments(tokens: TokenTally): ReadonlyArray<TokenSegment> {
  const gt = useGT();
  const cacheRead = tokens.cacheRead ?? 0;
  const cacheWrite = tokens.cacheWrite ?? 0;
  const reasoning = tokens.reasoning ?? 0;
  return [
    { id: "cacheRead", label: gt`Cached input`, value: cacheRead, color: tone("a", 165) },
    { id: "cacheWrite", label: gt`Cache write`, value: cacheWrite, color: tone("y", 80) },
    {
      id: "input",
      label: gt`New input`,
      value: Math.max(0, (tokens.input ?? 0) - cacheRead - cacheWrite),
      color: tone("a", 255),
    },
    {
      id: "output",
      label: gt`Output`,
      value: Math.max(0, (tokens.output ?? 0) - reasoning),
      color: tone("a", 45),
    },
    { id: "reasoning", label: gt`Reasoning`, value: reasoning, color: tone("b", 305) },
    {
      id: "unsplit",
      label: gt`Agents (total only)`,
      value: tokens.unsplit ?? 0,
      color: "var(--muted-foreground)",
    },
  ].filter((segment) => segment.value > 0);
}

export function TokenSplitBar({ scope }: { readonly scope: RunScopeStats }) {
  const format = useTokenFormat();
  const segments = useTokenSegments(scope.tokens);
  const total = tallyTotal(scope.tokens);
  if (total === undefined || total === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <div aria-hidden className="flex h-1.5 overflow-hidden rounded-full bg-muted">
        {segments.map((segment) => (
          <span
            key={segment.id}
            style={{ width: `${(segment.value / total) * 100}%`, backgroundColor: segment.color }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
        {segments.map((segment) => (
          <li key={segment.id} className="flex items-center gap-1">
            <span
              aria-hidden
              className="size-2 rounded-xs"
              style={{ backgroundColor: segment.color }}
            />
            <span className="text-muted-foreground">{segment.label}</span>
            <span className="tabular-nums">{format(segment.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
