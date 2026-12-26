import { useAtomValue } from "@effect/atom-react";
import { deriveRunStats, formatRunTokens } from "@t3tools/client-runtime/runStats";
import {
  deriveLatestContextWindowSnapshot,
  keptProviderTurns,
  latestProviderTurnTokenUsage,
} from "@t3tools/client-runtime/state/context-window";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PullRequestChecksState } from "@t3tools/contracts/pullRequest";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import { formatUsd } from "@t3tools/shared/usageFormat";
import { msg, part, plural, useGT, useMessages } from "gt-react";
import { BotIcon, GitBranchIcon, TimerIcon } from "lucide-react";
import type { ComponentType, ReactNode } from "react";

import { useDiffPanelStore } from "~/diffPanelStore";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { formatContextWindowTokens } from "~/lib/contextWindow";
import { useRightPanelStore, withPullRequestUrlHost } from "~/rightPanelStore";
import {
  useQuietThreadShell,
  useQuietThreadVisibleTurnItemsValue,
  useThreadOutline,
} from "~/state/entities";
import { useEnvironmentLabel } from "~/state/environments";
import { useLinkedThreadPullRequestSummary } from "~/state/pullRequests";
import { useEnvironmentQuery } from "~/state/query";
import { environmentThreadShells } from "~/state/threads";
import { vcsEnvironment } from "~/state/vcs";
import { RunDuration } from "../chat/RunStatsParts";
import { selectCompactionRows } from "../chat/threadSelections";
import { openContextWindowDialog } from "../contextWindowDialogState";
import { threadPullRequestPanelTarget } from "../pullRequest/pullRequestDetail.logic";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { resolveDisplayedThreadPr, useThreadDisplayedPullRequest } from "../ThreadStatusIndicators";
import { Button } from "../ui/button";

export interface StatusBarItemProps {
  readonly threadRef: ScopedThreadRef;
  readonly threadKey: string;
  /** Null for a draft, which has no thread detail to read yet. */
  readonly detailRef: ScopedThreadRef | null;
  readonly cwd: string | null;
}

export interface StatusBarItem {
  readonly id: string;
  /** A `msg` string, for the menus that hide items. */
  readonly label: string;
  readonly Component: ComponentType<StatusBarItemProps>;
}

function ItemButton(props: { readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <Button size="xs" variant="ghost-muted" onClick={props.onClick}>
      {props.children}
    </Button>
  );
}

function useGitStatus({ threadRef, cwd }: StatusBarItemProps) {
  return useEnvironmentQuery(
    cwd === null
      ? null
      : vcsEnvironment.status({ environmentId: threadRef.environmentId, input: { cwd } }),
  ).data;
}

function BranchItem(props: StatusBarItemProps) {
  const gt = useGT();
  const status = useGitStatus(props);
  if (!status?.isRepo || !status.refName) return null;
  const count = status.workingTree.fileCount ?? status.workingTree.files.length;
  return (
    <ItemButton
      onClick={() => {
        useDiffPanelStore.getState().selectDefaultScope(props.threadRef);
        useRightPanelStore.getState().open(props.threadRef, "diff");
      }}
    >
      <GitBranchIcon aria-hidden />
      <span className="max-w-48 truncate">{status.refName}</span>
      {count === 0 ? null : (
        <span>
          {gt`${plural(
            { count },
            { one: part`${{ count }} changed file`, other: part`${{ count }} changed files` },
          )}`}
        </span>
      )}
    </ItemButton>
  );
}

const CHECKS_LABELS: Record<PullRequestChecksState, string> = {
  passing: msg("checks passing"),
  failing: msg("checks failing"),
  pending: msg("checks pending"),
};

function PullRequestItem(props: StatusBarItemProps) {
  const shell = useQuietThreadShell(props.threadRef);
  const status = useGitStatus(props);
  return shell === null ? null : (
    <ShellPullRequest threadRef={props.threadRef} shell={shell} gitStatus={status} />
  );
}

function ShellPullRequest(props: {
  readonly threadRef: ScopedThreadRef;
  readonly shell: NonNullable<ReturnType<typeof useQuietThreadShell>>;
  readonly gitStatus: ReturnType<typeof useGitStatus>;
}) {
  const m = useMessages();
  const { shell, gitStatus } = props;
  const environmentId = props.threadRef.environmentId;
  const branchPr = resolveDisplayedThreadPr({
    threadBranch: shell.branch,
    gitStatus,
    linkedPullRequest: shell.linkedPullRequest,
    pullRequests: shell.pullRequests,
  });
  const displayed = useThreadDisplayedPullRequest(
    environmentId,
    shell,
    branchPr,
    gitStatus?.sourceControlProvider,
  );
  const summary = useLinkedThreadPullRequestSummary(
    environmentId,
    shell.projectId,
    displayed.currentLink,
  );
  const { status, pr, number, url } = displayed;
  if (number === undefined || url === undefined) return null;
  const checks =
    pr?.state === "open"
      ? (summary?.checksState ?? displayed.currentLink?.snapshot?.checksState)
      : null;
  const open = () => {
    const target = threadPullRequestPanelTarget({
      projectId: shell.projectId,
      pullRequests: visibleThreadPullRequests(shell.pullRequests ?? []),
      linkedPullRequest: shell.linkedPullRequest,
      branchPullRequest: shell.branchPullRequest,
    });
    if (target === null) window.open(url, "_blank", "noopener,noreferrer");
    else {
      useRightPanelStore
        .getState()
        .openPullRequest(props.threadRef, withPullRequestUrlHost(target));
    }
  };
  return (
    <ItemButton onClick={open}>
      {status ? (
        <status.Icon aria-hidden className={status.colorClass} />
      ) : (
        <PullRequestGlyph.pullRequest aria-hidden />
      )}
      {/* A link not read yet has a number and no state. */}
      <span>{status?.tooltipLead ?? `#${number}`}</span>
      {checks ? <span>{m(CHECKS_LABELS[checks])}</span> : null}
    </ItemButton>
  );
}

function ContextItem(props: StatusBarItemProps) {
  return props.detailRef === null ? null : (
    <ThreadContext threadRef={props.threadRef} detailRef={props.detailRef} />
  );
}

const RING_CIRCUMFERENCE = 2 * Math.PI * 6;

function ThreadContext(props: {
  readonly threadRef: ScopedThreadRef;
  readonly detailRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const projection = useThreadOutline(props.detailRef)?.projection ?? null;
  const rows = useQuietThreadVisibleTurnItemsValue(props.detailRef, selectCompactionRows);
  const providerThread = projection?.providerThreads.find(
    (thread) => thread.id === projection.thread.activeProviderThreadId,
  );
  const usage = deriveLatestContextWindowSnapshot(
    rows,
    latestProviderTurnTokenUsage(
      projection ? keptProviderTurns(projection) : [],
      projection,
      providerThread,
    ),
    providerThread,
  );
  if (!usage) return null;
  const percentage = usage.usedPercentage;
  return (
    <ItemButton onClick={() => openContextWindowDialog(props.threadRef)}>
      {percentage === null ? null : (
        <svg aria-hidden viewBox="0 0 16 16" fill="none" className="size-3.5 -rotate-90">
          <circle cx="8" cy="8" r="6" strokeWidth="2.5" className="stroke-border" />
          <circle
            cx="8"
            cy="8"
            r="6"
            strokeWidth="2.5"
            className="stroke-current"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={RING_CIRCUMFERENCE * (1 - percentage / 100)}
          />
        </svg>
      )}
      <span>
        {percentage === null
          ? gt`Context ${{ used: formatContextWindowTokens(usage.usedTokens, locale) }}`
          : gt`Context ${{ percent: Math.round(percentage) }}%`}
      </span>
    </ItemButton>
  );
}

function useRunStats(detailRef: ScopedThreadRef | null) {
  const projection = useThreadOutline(detailRef)?.projection;
  return projection === undefined ? null : deriveRunStats(projection);
}

function RunItem(props: StatusBarItemProps) {
  const locale = useFormattingLocale();
  const stats = useRunStats(props.detailRef);
  if (!stats) return null;
  const tokens = formatRunTokens(stats.current.tokens, locale);
  return (
    <span className="flex items-center gap-1.5 tabular-nums">
      <TimerIcon aria-hidden className="size-3.5" />
      <RunDuration environmentId={props.threadRef.environmentId} windows={stats.current.windows} />
      {tokens === null ? null : <span>{tokens}</span>}
    </span>
  );
}

function CostItem(props: StatusBarItemProps) {
  const gt = useGT();
  const thread = useRunStats(props.detailRef)?.thread;
  const cost = thread?.costUsd ?? thread?.agentCostUsd;
  return cost ? <span>{gt`Thread cost ${{ cost: formatUsd(cost) }}`}</span> : null;
}

function AgentsItem(props: StatusBarItemProps) {
  const gt = useGT();
  const running = useQuietThreadShell(props.threadRef)?.runningSubagentCount ?? 0;
  const { environmentId, threadId } = props.threadRef;
  // Subagent threads are counted by their parent.
  const others = useAtomValue(
    environmentThreadShells.threadShellsAtom,
    (shells) =>
      shells.filter(
        (shell) =>
          shell.environmentId === environmentId &&
          shell.id !== threadId &&
          shell.lineage.relationshipToParent !== "subagent" &&
          threadRuntimeIsActive(shell.runtime),
      ).length,
  );
  return (
    <>
      {running === 0 ? null : (
        <ItemButton
          onClick={() => useRightPanelStore.getState().open(props.threadRef, "agent-hub")}
        >
          <BotIcon aria-hidden />
          <span>
            {gt`${plural(
              { count: running },
              {
                one: part`${{ count: running }} agent running`,
                other: part`${{ count: running }} agents running`,
              },
            )}`}
          </span>
        </ItemButton>
      )}
      {others === 0 ? null : (
        <span>
          {gt`${plural(
            { count: others },
            {
              one: part`${{ count: others }} other thread working`,
              other: part`${{ count: others }} other threads working`,
            },
          )}`}
        </span>
      )}
    </>
  );
}

function EnvironmentItem(props: StatusBarItemProps) {
  const label = useEnvironmentLabel(props.threadRef.environmentId);
  return label ? <span className="ms-auto max-w-48 truncate">{label}</span> : null;
}

export const STATUS_BAR_ITEMS: ReadonlyArray<StatusBarItem> = [
  { id: "branch", label: msg("Branch and changes"), Component: BranchItem },
  { id: "pull-request", label: msg("Pull request"), Component: PullRequestItem },
  { id: "context", label: msg("Context used"), Component: ContextItem },
  { id: "run", label: msg("Run time and tokens"), Component: RunItem },
  { id: "cost", label: msg("Thread cost"), Component: CostItem },
  { id: "agents", label: msg("Running agents"), Component: AgentsItem },
  { id: "environment", label: msg("Environment"), Component: EnvironmentItem },
];
