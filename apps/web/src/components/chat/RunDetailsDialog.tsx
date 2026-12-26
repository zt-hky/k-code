import {
  cacheHitPercent,
  outputTokensPerSecond,
  tallyTotal,
  windowsTimes,
  type RunScopeStats,
  type RunStats,
  type RunStatsAgent,
  type RunStatsTurn,
} from "@t3tools/client-runtime/runStats";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { formatUsd } from "@t3tools/shared/usageFormat";
import { useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BotIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  DatabaseZapIcon,
  InfoIcon,
  TimerIcon,
  WrenchIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { useRightPanelStore } from "../../rightPanelStore";
import { AgentStatusIcon } from "../agentHub/AgentHubParts";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { RunDuration, TokenSplitBar, useTokenFormat } from "./RunStatsParts";

type ScopeKey = "current" | "thread";
type SortKey = "name" | "time" | "input" | "output" | "cacheRead" | "tokens" | "tools";
interface Sort {
  readonly key: SortKey;
  readonly descending: boolean;
}

export function RunDetailsDialog(props: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly stats: RunStats;
  /** Older history is not loaded, so whole-thread figures are a lower bound. */
  readonly partialHistory: boolean;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPopup className="sm:max-w-4xl">
        <RunDetails {...props} />
      </DialogPopup>
    </Dialog>
  );
}

function RunDetails(props: Parameters<typeof RunDetailsDialog>[0]) {
  const gt = useGT();
  const [scopeKey, setScopeKey] = useState<ScopeKey>("current");
  const [sort, setSort] = useState<Sort | null>(null);
  const scope = props.stats[scopeKey];
  const partial = scopeKey === "thread" && props.partialHistory;
  const openAgent = (agent: RunStatsAgent) => {
    props.onOpenChange(false);
    if (agent.subagent === null) return;
    useRightPanelStore
      .getState()
      .updateAgentHub(scopeThreadRef(props.environmentId, props.threadId), {
        mode: "panel",
        focusedSubagentId: agent.subagent.id,
      });
  };
  return (
    <>
      <DialogHeader>
        <div className="flex flex-wrap items-center gap-2 pe-8">
          <DialogTitle>{gt`Run details`}</DialogTitle>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button size="icon-xs" variant="ghost-muted" aria-label={gt`How this is counted`}>
                  <InfoIcon />
                </Button>
              }
            />
            <TooltipPopup className="max-w-72">
              {partial
                ? gt`A run lasts from a message sent to an idle thread until it is idle again. Waiting for you is counted apart. Older history is not loaded, so thread totals are at least this much.`
                : gt`A run lasts from a message sent to an idle thread until it is idle again. Waiting for you is counted apart.`}
            </TooltipPopup>
          </Tooltip>
          <ToggleGroup
            className="ms-auto"
            aria-label={gt`Scope`}
            value={[scopeKey]}
            onValueChange={(value) => {
              const next = value[0];
              if (next === "current" || next === "thread") setScopeKey(next);
            }}
          >
            <Toggle value="current">{gt`This run`}</Toggle>
            <Toggle value="thread">{gt`Whole thread`}</Toggle>
          </ToggleGroup>
        </div>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-4">
          <Summary environmentId={props.environmentId} scope={scope} partial={partial} />
          <TokenSplitBar scope={scope} />
          <TurnTimeline turns={scope.turns} />
          <AgentTable
            environmentId={props.environmentId}
            scope={scope}
            sort={sort}
            onSort={(key) =>
              setSort({ key, descending: sort?.key === key ? !sort.descending : key !== "name" })
            }
            onOpen={openAgent}
          />
        </div>
      </DialogPanel>
    </>
  );
}

function Stat(props: {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex min-w-16 flex-col gap-0.5 max-sm:min-w-0">
      <span className="text-xs text-muted-foreground max-sm:text-2xs">{props.label}</span>
      <span className="flex items-center gap-1 text-base font-medium tabular-nums max-sm:text-sm [&_svg]:size-3.5 [&_svg]:text-muted-foreground">
        {props.icon}
        {props.children}
      </span>
    </div>
  );
}

function Summary(props: {
  readonly environmentId: EnvironmentId;
  readonly scope: RunScopeStats;
  readonly partial: boolean;
}) {
  const gt = useGT();
  const format = useTokenFormat();
  const { scope, environmentId } = props;
  const [openedAt] = useState(() => Date.now());
  const cacheHit = cacheHitPercent(scope.tokens);
  const speed = outputTokensPerSecond(scope, openedAt);
  const waited = windowsTimes(scope.windows, openedAt).waitingMs > 0;
  const cost = scope.costUsd ?? scope.agentCostUsd;
  const prefix = props.partial ? "≥ " : "";
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-3 max-sm:gap-x-4 max-sm:gap-y-2">
      <Stat label={gt`Time`} icon={<TimerIcon aria-hidden />}>
        <RunDuration environmentId={environmentId} windows={scope.windows} />
      </Stat>
      {waited ? (
        <Stat label={gt`Waiting for you`}>
          <RunDuration environmentId={environmentId} windows={scope.windows} measure="waitingMs" />
        </Stat>
      ) : null}
      {scope.tokens.input === undefined ? null : (
        <Stat label={gt`Tokens in`} icon={<ArrowUpIcon aria-hidden />}>
          {prefix}
          {format(scope.tokens.input)}
        </Stat>
      )}
      {scope.tokens.output === undefined ? null : (
        <Stat label={gt`Tokens out`} icon={<ArrowDownIcon aria-hidden />}>
          {prefix}
          {format(scope.tokens.output)}
        </Stat>
      )}
      {cacheHit === undefined ? null : (
        <Stat label={gt`Cache hit`}>{`${Math.round(cacheHit)}%`}</Stat>
      )}
      {speed === undefined ? null : <Stat label={gt`Output/s`}>{Math.round(speed)}</Stat>}
      {cost === undefined ? null : (
        <Stat label={scope.costUsd === undefined ? gt`Agent cost` : gt`Cost`}>
          {formatUsd(cost)}
        </Stat>
      )}
      {scope.agentCount === 0 ? null : (
        <Stat label={gt`Agents running`} icon={<BotIcon aria-hidden />}>
          {scope.runningAgentCount}/{scope.agentCount}
        </Stat>
      )}
    </div>
  );
}

const TIMELINE_TURNS = 60;

function TurnTimeline({ turns }: { readonly turns: ReadonlyArray<RunStatsTurn> }) {
  const gt = useGT();
  const format = useTokenFormat();
  if (turns.length < 2) return null;
  const shown = turns.slice(-TIMELINE_TURNS);
  const sizeOf = (turn: RunStatsTurn) =>
    tallyTotal(turn.tokens) ?? Math.max(0, (turn.endMs ?? turn.startMs) - turn.startMs);
  const largest = Math.max(1, ...shown.map(sizeOf));
  return (
    <div role="img" aria-label={gt`Tokens per turn`} className="flex h-8 items-end gap-0.5">
      {shown.map((turn) => (
        <Tooltip key={turn.id}>
          <TooltipTrigger
            render={
              <span
                className={
                  turn.status === "failed"
                    ? "min-h-0.5 max-w-3 flex-1 rounded-xs bg-destructive"
                    : "min-h-0.5 max-w-3 flex-1 rounded-xs bg-muted-foreground/50"
                }
                style={{ height: `${(sizeOf(turn) / largest) * 100}%` }}
              />
            }
          />
          <TooltipPopup>
            {[
              tallyTotal(turn.tokens) === undefined ? null : format(tallyTotal(turn.tokens)),
              turn.endMs === null ? null : `${Math.round((turn.endMs - turn.startMs) / 1000)}s`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </TooltipPopup>
        </Tooltip>
      ))}
    </div>
  );
}

function sortAgents(
  agents: ReadonlyArray<RunStatsAgent>,
  sort: Sort | null,
  nowMs: number,
): ReadonlyArray<RunStatsAgent> {
  if (sort === null) return agents;
  const value = (agent: RunStatsAgent) =>
    sort.key === "time"
      ? windowsTimes(agent.windows, nowMs).activeMs
      : sort.key === "tokens"
        ? (tallyTotal(agent.tokens) ?? -1)
        : sort.key === "tools"
          ? (agent.toolCalls ?? -1)
          : sort.key === "name"
            ? 0
            : (agent.tokens[sort.key] ?? -1);
  const sorted = agents.toSorted((left, right) =>
    sort.key === "name"
      ? (left.title ?? "").localeCompare(right.title ?? "")
      : value(left) - value(right),
  );
  return sort.descending ? sorted.toReversed() : sorted;
}

function AgentTable(props: {
  readonly environmentId: EnvironmentId;
  readonly scope: RunScopeStats;
  readonly sort: Sort | null;
  readonly onSort: (key: SortKey) => void;
  readonly onOpen: (agent: RunStatsAgent) => void;
}) {
  const gt = useGT();
  const format = useTokenFormat();
  const [openedAt] = useState(() => Date.now());
  const total = tallyTotal(props.scope.tokens);
  const { tree } = props.scope;
  // The main agent stays on top; sorting orders its subagents and theirs, keeping each under its parent.
  const rows: Array<{ agent: RunStatsAgent; depth: number }> = [];
  const visit = (agent: RunStatsAgent, depth: number) => {
    rows.push({ agent, depth });
    for (const child of sortAgents(agent.children, props.sort, openedAt)) visit(child, depth + 1);
  };
  visit(tree, 0);

  const head = (key: SortKey, label: string) => (
    <TableHead
      className={
        // A phone lists these under the agent's name instead.
        key === "name" || key === "tokens" ? undefined : "max-sm:hidden"
      }
      aria-sort={
        props.sort?.key === key ? (props.sort.descending ? "descending" : "ascending") : "none"
      }
    >
      <Button size="xs" variant="ghost-muted" className="-ms-2" onClick={() => props.onSort(key)}>
        {label}
        {props.sort?.key === key ? (
          props.sort.descending ? (
            <ChevronDownIcon aria-hidden />
          ) : (
            <ChevronUpIcon aria-hidden />
          )
        ) : null}
      </Button>
    </TableHead>
  );

  return (
    <Table>
      <TableHeader>
        <TableRow>
          {head("name", gt`Agent`)}
          {head("time", gt`Time`)}
          {head("input", gt`Tokens in`)}
          {head("output", gt`Tokens out`)}
          {head("cacheRead", gt({ context: "input tokens read from the prompt cache" })`Cached`)}
          {head("tokens", gt({ context: "all tokens an agent used" })`Total`)}
          {head("tools", gt`Tools`)}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ agent, depth }) => {
          const tokens = tallyTotal(agent.tokens);
          const { input, output, cacheRead } = agent.tokens;
          const cacheHit = cacheHitPercent(agent.tokens);
          const name = agent.kind === "main" ? gt`Main agent` : (agent.title ?? gt`Subagent`);
          return (
            <TableRow key={agent.id}>
              <TableCell className="w-full max-w-0">
                <button
                  type="button"
                  className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-sm max-sm:gap-1.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:min-h-11"
                  style={{ paddingInlineStart: `${depth * 0.75}rem` }}
                  onClick={() => props.onOpen(agent)}
                >
                  <AgentStatusIcon status={agent.status} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate max-sm:whitespace-normal">{name}</span>
                    <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground max-sm:text-3xs">
                      {agent.model === null ? null : (
                        <span className="truncate">
                          {agent.model.slice(agent.model.lastIndexOf("/") + 1)}
                        </span>
                      )}
                      {agent.toolCalls === undefined ? null : (
                        <span className="flex shrink-0 items-center gap-0.5 tabular-nums sm:hidden [&_svg]:size-2.5">
                          <WrenchIcon aria-label={gt`Tools`} />
                          {agent.toolCalls}
                        </span>
                      )}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-1.5 text-3xs text-muted-foreground tabular-nums sm:hidden [&_svg]:size-2.5">
                      {agent.windows.length === 0 ? null : (
                        <span className="flex items-center gap-0.5">
                          <TimerIcon aria-label={gt`Time`} />
                          <RunDuration
                            environmentId={props.environmentId}
                            windows={agent.windows}
                          />
                        </span>
                      )}
                      {input === undefined ? null : (
                        <span className="flex items-center gap-0.5">
                          <ArrowUpIcon aria-label={gt`Tokens in`} />
                          {format(input)}
                        </span>
                      )}
                      {output === undefined ? null : (
                        <span className="flex items-center gap-0.5">
                          <ArrowDownIcon aria-label={gt`Tokens out`} />
                          {format(output)}
                        </span>
                      )}
                      {cacheRead === undefined ? null : (
                        <span className="flex items-center gap-0.5">
                          <DatabaseZapIcon aria-label={gt`Cached input`} />
                          {format(cacheRead)}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </TableCell>
              <TableCell className="max-sm:hidden">
                {agent.windows.length === 0 ? (
                  "–"
                ) : (
                  <RunDuration environmentId={props.environmentId} windows={agent.windows} />
                )}
              </TableCell>
              <TableCell className="max-sm:hidden">
                <span className="tabular-nums">{format(input)}</span>
              </TableCell>
              <TableCell className="max-sm:hidden">
                <span className="tabular-nums">{format(output)}</span>
              </TableCell>
              <TableCell className="max-sm:hidden">
                <span className="tabular-nums">
                  {format(cacheRead)}
                  {cacheHit === undefined ? null : (
                    <span className="ms-1 text-muted-foreground">{`${Math.round(cacheHit)}%`}</span>
                  )}
                </span>
              </TableCell>
              <TableCell>
                <div className="flex w-16 flex-col gap-1 max-sm:w-10">
                  <span className="tabular-nums">{format(tokens)}</span>
                  <span aria-hidden className="h-1 overflow-hidden rounded-full bg-muted">
                    {tokens === undefined || !total ? null : (
                      <span
                        className="block h-full bg-muted-foreground"
                        style={{ width: `${Math.min(100, (tokens / total) * 100)}%` }}
                      />
                    )}
                  </span>
                </div>
              </TableCell>
              <TableCell className="max-sm:hidden">
                <span className="tabular-nums">{agent.toolCalls ?? "–"}</span>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
