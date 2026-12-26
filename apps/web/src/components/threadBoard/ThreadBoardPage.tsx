import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  deriveThreadBoard,
  THREAD_BOARD_LANE_LABELS,
  THREAD_BOARD_LANES,
  THREAD_BOARD_REASON_LABELS,
  type ThreadBoardCard,
  type ThreadBoardLane,
} from "@t3tools/client-runtime/state/thread-board";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";

import { isElectron } from "~/env";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useDelegatedUnderParent, useProjects, useVisibleThreadShells } from "../../state/entities";
import { textDirection } from "../../textDirection";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { resolvePullRequestState } from "../pullRequest/pullRequestPresentation";
import { RelativeTime } from "../RelativeTime";
import { resolveThreadLastVisitedAt, useSnoozeWakeClock } from "../Sidebar.logic";
import { resolveSidebarThreadStatus, ThreadTopStatusLabel } from "../sidebar/SidebarThreadRow";
import { SidebarInset } from "../ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";

function BoardCard(props: {
  readonly card: ThreadBoardCard<EnvironmentThreadShell>;
  readonly projectName: string | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const { thread, reason, pullRequest } = props.card;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const localLastVisitedAt = useUiStateStore(
    (state) => state.threadLastVisitedAtById[scopedThreadKey(threadRef)],
  );
  const { status, topStatus } = resolveSidebarThreadStatus(
    thread,
    resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt),
    null,
    gt,
  );
  const state = pullRequest?.snapshot;
  const pullRequestIcon = resolvePullRequestState(
    { state: state?.state ?? "open", isDraft: state?.isDraft ?? false },
    m,
  );
  return (
    <Link
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(threadRef)}
      className="flex flex-col gap-1.5 rounded-lg border bg-card p-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <span className="line-clamp-2 font-medium" dir={textDirection(thread.title)}>
        {thread.title}
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {topStatus ? (
          <ThreadTopStatusLabel topStatus={topStatus} status={status} thread={thread} />
        ) : null}
        {reason ? <span>{m(THREAD_BOARD_REASON_LABELS[reason])}</span> : null}
        {pullRequest ? (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <pullRequestIcon.Icon
              aria-hidden
              className={`size-3.5 ${pullRequestIcon.toneClassName}`}
            />
            #{pullRequest.number}
          </span>
        ) : null}
      </span>
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 truncate" dir="auto">
          {props.projectName}
        </span>
        <RelativeTime timestamp={thread.updatedAt} />
      </span>
    </Link>
  );
}

function BoardLane(props: {
  readonly lane: ThreadBoardLane;
  readonly cards: ReadonlyArray<ThreadBoardCard<EnvironmentThreadShell>>;
  readonly projectNames: ReadonlyMap<string, string>;
}) {
  const m = useMessages();
  const label = m(THREAD_BOARD_LANE_LABELS[props.lane]);
  return (
    <section className="flex min-h-0 snap-start flex-col" aria-label={label}>
      <h2 className="flex items-baseline gap-2 px-1 pb-2 text-sm font-medium">
        {label}
        <span className="text-xs tabular-nums text-muted-foreground">{props.cards.length}</span>
      </h2>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-1">
        {props.cards.map((card) => (
          <BoardCard
            key={`${card.thread.environmentId}:${card.thread.id}`}
            card={card}
            projectName={props.projectNames.get(
              `${card.thread.environmentId}:${card.thread.projectId}`,
            )}
          />
        ))}
        {props.cards.length === 0 ? (
          <p className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
            <T>Nothing here</T>
          </p>
        ) : null}
      </div>
    </section>
  );
}

export function ThreadBoardPage() {
  const gt = useGT();
  const threads = useVisibleThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const projects = useProjects();
  const clock = useSnoozeWakeClock(threads);
  const board = deriveThreadBoard({
    threads,
    delegatedUnderParent,
    now: new Date(clock).toISOString(),
  });
  const projectNames = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project.title]),
  );
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <WorkspacePageHeader electron={isElectron} className="bg-background">
        <WorkspaceBreadcrumb ariaLabel={gt`Board breadcrumb`}>
          <WorkspaceBreadcrumbItem current>
            <h1 className="truncate">
              <T context="page title: threads in columns by whose turn it is">Board</T>
            </h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
      </WorkspacePageHeader>
      <div
        {...workspaceAreaProps("thread-board", 1, gt`Board`)}
        className="grid min-h-0 flex-1 snap-x snap-proximity scroll-p-3 auto-cols-[minmax(17rem,1fr)] grid-flow-col gap-3 overflow-x-auto p-3 sm:scroll-p-4 sm:p-4"
      >
        {THREAD_BOARD_LANES.map((lane) => (
          <BoardLane key={lane} lane={lane} cards={board[lane]} projectNames={projectNames} />
        ))}
      </div>
    </SidebarInset>
  );
}
