import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  cacheHitPercent,
  deriveRunStats,
  isWindowWaiting,
  outputTokensPerSecond,
  tallyTotal,
  type RunStats,
} from "@t3tools/client-runtime/runStats";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { formatUsd } from "@t3tools/shared/usageFormat";
import { useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BotIcon,
  DatabaseZapIcon,
  PauseIcon,
  SigmaIcon,
  TimerIcon,
} from "lucide-react";
import { useState } from "react";

import { useThreadHistory, useThreadOutline } from "../../state/entities";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { RunDetailsDialog } from "./RunDetailsDialog";
import { RunDuration, TokenSplitBar, useTokenFormat } from "./RunStatsParts";

/**
 * The run timer and token counts beside the composer's attach button. It reads the thread itself,
 * and the timer writes into its own node, so a tick renders neither the composer nor the timeline.
 */
export function ComposerRunStats(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const ref = scopeThreadRef(props.environmentId, props.threadId);
  const projection = useThreadOutline(ref)?.projection;
  const { hasMoreHistory } = useThreadHistory(ref);
  const stats = projection === undefined ? null : deriveRunStats(projection);
  if (stats === null) return null;
  return <RunStatsCluster {...props} stats={stats} partialHistory={hasMoreHistory} />;
}

function RunStatsCluster(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly stats: RunStats;
  readonly partialHistory: boolean;
}) {
  const gt = useGT();
  const format = useTokenFormat();
  const [open, setOpen] = useState(false);
  const { current, running } = props.stats;
  const last = current.windows.at(-1);
  const waiting = last !== undefined && isWindowWaiting(last);
  const { input, output, cacheRead } = current.tokens;
  const total = tallyTotal(current.tokens);
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="xs"
              variant="ghost-muted"
              aria-label={gt`Run details`}
              aria-haspopup="dialog"
              className="me-2 shrink-0"
              onClick={() => setOpen(true)}
            />
          }
        >
          <span className={cn("flex items-center gap-1", !running && "opacity-70")}>
            {waiting ? <PauseIcon aria-hidden /> : <TimerIcon aria-hidden />}
            <RunDuration
              environmentId={props.environmentId}
              windows={current.windows}
              className={cn("text-start", running && "min-w-[5ch]")}
            />
          </span>
          {input === undefined ? null : (
            <span
              className={cn(
                "flex items-center gap-0.5 @max-[36rem]/composer-footer:hidden",
                !running && "opacity-70",
              )}
            >
              <ArrowUpIcon aria-hidden />
              <span className="min-w-[4ch] text-start tabular-nums">{format(input)}</span>
            </span>
          )}
          {output === undefined ? null : (
            <span
              className={cn(
                "flex items-center gap-0.5 @max-[36rem]/composer-footer:hidden",
                !running && "opacity-70",
              )}
            >
              <ArrowDownIcon aria-hidden />
              <span className="min-w-[4ch] text-start tabular-nums">{format(output)}</span>
            </span>
          )}
          {cacheRead === undefined ? null : (
            <span
              className={cn(
                "flex items-center gap-0.5 @max-[36rem]/composer-footer:hidden",
                !running && "opacity-70",
              )}
            >
              <DatabaseZapIcon aria-hidden />
              <span className="min-w-[4ch] text-start tabular-nums">{format(cacheRead)}</span>
            </span>
          )}
          {total === undefined ? null : (
            <span
              className={cn(
                "flex items-center gap-0.5",
                !running && "opacity-70",
                // With no split to show, the total is the only count at any width.
                (input !== undefined || output !== undefined) &&
                  "hidden @max-[36rem]/composer-footer:flex",
              )}
            >
              <SigmaIcon aria-hidden />
              <span className="tabular-nums">{format(total)}</span>
            </span>
          )}
        </TooltipTrigger>
        <TooltipPopup side="top" align="start" className="w-72">
          <RunStatsSummary environmentId={props.environmentId} stats={props.stats} />
        </TooltipPopup>
      </Tooltip>
      {open ? <RunDetailsDialog {...props} open onOpenChange={setOpen} /> : null}
    </>
  );
}

function RunStatsSummary(props: {
  readonly environmentId: EnvironmentId;
  readonly stats: RunStats;
}) {
  const gt = useGT();
  const format = useTokenFormat();
  const [openedAt] = useState(() => Date.now());
  const { current, thread } = props.stats;
  const cacheHit = cacheHitPercent(current.tokens);
  const speed = outputTokensPerSecond(current, openedAt);
  return (
    <div className="flex flex-col gap-2 py-1">
      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 gap-y-1 tabular-nums">
        <span />
        <span className="text-end text-muted-foreground">{gt`This run`}</span>
        <span className="text-end text-muted-foreground">{gt`Thread`}</span>
        <span className="text-muted-foreground">{gt`Time`}</span>
        <RunDuration
          environmentId={props.environmentId}
          windows={current.windows}
          className="text-end"
        />
        <RunDuration
          environmentId={props.environmentId}
          windows={thread.windows}
          className="text-end"
        />
        {tallyTotal(thread.tokens) === undefined ? null : (
          <>
            <span className="text-muted-foreground">{gt`Tokens`}</span>
            <span className="text-end">{format(tallyTotal(current.tokens))}</span>
            <span className="text-end">{format(tallyTotal(thread.tokens))}</span>
          </>
        )}
        {thread.costUsd === undefined && thread.agentCostUsd === undefined ? null : (
          <>
            <span className="text-muted-foreground">
              {thread.costUsd === undefined ? gt`Agent cost` : gt`Cost`}
            </span>
            <span className="text-end">
              {current.agentCostUsd === undefined || thread.costUsd !== undefined
                ? "–"
                : formatUsd(current.agentCostUsd)}
            </span>
            <span className="text-end">
              {formatUsd(thread.costUsd ?? thread.agentCostUsd ?? 0)}
            </span>
          </>
        )}
      </div>
      <TokenSplitBar scope={current} />
      <div className="flex flex-wrap gap-x-3 text-muted-foreground tabular-nums">
        {cacheHit === undefined ? null : (
          <span>{gt`Cache hit ${{ percent: Math.round(cacheHit) }}%`}</span>
        )}
        {speed === undefined ? null : <span>{gt`${{ rate: Math.round(speed) }} tok/s`}</span>}
        {current.runningAgentCount === 0 ? null : (
          <span className="flex items-center gap-1">
            <BotIcon aria-hidden className="size-3" />
            {current.runningAgentCount}
            <span className="sr-only">{gt`Agents running`}</span>
          </span>
        )}
      </div>
    </div>
  );
}
