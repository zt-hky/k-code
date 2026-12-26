import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import { msg, type Msg } from "gt-i18n";

import { pullRequestAuthorPriority, threadPullRequestsOf } from "../threadPullRequests.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import { partitionThreadList, type PartitionThreadListInput } from "./threadList.ts";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListStatus,
} from "./threadStatus.ts";

export const THREAD_BOARD_LANES = ["needsYou", "working", "inReview", "ready"] as const;
export type ThreadBoardLane = (typeof THREAD_BOARD_LANES)[number];

export type ThreadBoardReason =
  | "approved"
  | "awaitingReview"
  | "changesRequested"
  | "checksFailing"
  | "checksRunning"
  | "closed"
  | "conflicts"
  | "draft"
  | "mergeable"
  | "merged"
  | "open"
  | "planReady";

export const THREAD_BOARD_LANE_LABELS: Record<ThreadBoardLane, string | Msg> = {
  needsYou: msg({ context: "thread board column: your turn to act" })`Needs you`,
  working: msg({ context: "thread board column" })`Working`,
  inReview: msg({ context: "thread board column: open pull requests" })`In review`,
  ready: msg({ context: "thread board column: ready to merge, or merged" })`Ready`,
};

export const THREAD_BOARD_REASON_LABELS: Record<ThreadBoardReason, string | Msg> = {
  approved: msg({ context: "review decision" })`Approved`,
  awaitingReview: msg("Awaiting review"),
  changesRequested: msg("Changes requested"),
  checksFailing: msg("Checks failing"),
  checksRunning: msg("Checks running"),
  closed: msg({ context: "pull request state" })`Closed`,
  conflicts: msg("Has conflicts"),
  draft: msg({ context: "pull request state" })`Draft`,
  mergeable: msg("Ready to merge"),
  merged: msg({ context: "pull request state" })`Merged`,
  open: msg({ context: "pull request state" })`Open`,
  planReady: msg("Plan Ready"),
};

export interface ThreadBoardPlacement {
  readonly lane: ThreadBoardLane;
  /** Why the thread sits in its lane when its row status alone does not say. */
  readonly reason: ThreadBoardReason | null;
  readonly pullRequest: ThreadPullRequestLink | null;
}

export type ThreadBoardCard<T> = ThreadBoardPlacement & { readonly thread: T };
export type ThreadBoard<T> = Record<ThreadBoardLane, ReadonlyArray<ThreadBoardCard<T>>>;

const STATUS_LANES: Partial<Record<ThreadListStatus, ThreadBoardLane>> = {
  approval: "needsYou",
  input: "needsYou",
  action: "needsYou",
  request: "needsYou",
  failed: "needsYou",
  limited: "needsYou",
  preparing: "working",
  working: "working",
  waiting: "working",
};

function openPullRequestReason({ snapshot }: ThreadPullRequestLink): ThreadBoardReason {
  if (snapshot === null) return "open";
  if (snapshot.mergeability === "conflicting") return "conflicts";
  if (snapshot.reviewDecision === "changes-requested") return "changesRequested";
  if (snapshot.checksState === "failing") return "checksFailing";
  if (snapshot.isDraft) return "draft";
  if (snapshot.checksState === "pending") return "checksRunning";
  if (snapshot.reviewDecision === "review-required") return "awaitingReview";
  if (snapshot.reviewDecision === "approved") return "approved";
  return snapshot.checksState === "passing" || snapshot.mergeability === "mergeable"
    ? "mergeable"
    : "open";
}

/** The thread's pull request that is furthest from landing; one that is ready cannot speak for it. */
function leastReadyPullRequest(links: ReadonlyArray<ThreadPullRequestLink>) {
  let least: { link: ThreadPullRequestLink; rank: number } | null = null;
  for (const link of links) {
    if (link.snapshot !== null && link.snapshot.state !== "open") continue;
    const reason = openPullRequestReason(link);
    const landed = reason === "approved" || reason === "mergeable";
    const rank = landed ? 5 : pullRequestAuthorPriority(link.snapshot ?? { state: "open" });
    if (least === null || rank < least.rank) least = { link, rank };
  }
  return least?.link ?? null;
}

function landedPullRequest(
  links: ReadonlyArray<ThreadPullRequestLink>,
  lastPromptAt: string | null | undefined,
): ThreadPullRequestLink | null {
  const last = links.at(-1);
  if (last === undefined) return null;
  // A prompt after everything landed starts the next change, so the old pull requests are history.
  const landedAt = Math.max(
    ...links.map(({ snapshot }) => Date.parse(snapshot?.mergedAt ?? snapshot?.closedAt ?? "") || 0),
  );
  return landedAt > 0 && Date.parse(lastPromptAt ?? "") > landedAt ? null : last;
}

export function resolveThreadBoardPlacement(thread: EnvironmentThreadShell): ThreadBoardPlacement {
  // A dropped connection says nothing about whose turn it is, so it must not move the card.
  const status = resolveThreadListRowStatus({ ...thread, connectionPhase: undefined });
  const links = visibleThreadPullRequests(threadPullRequestsOf(thread));
  const open = leastReadyPullRequest(links);
  const statusLane = STATUS_LANES[status];
  if (statusLane !== undefined) return { lane: statusLane, reason: null, pullRequest: open };
  if (open !== null) {
    const reason = openPullRequestReason(open);
    const ready = reason === "approved" || reason === "mergeable";
    return { lane: ready ? "ready" : "inReview", reason, pullRequest: open };
  }
  const landed = landedPullRequest(
    links,
    thread.latestUserAuthoredMessageAt ?? thread.latestUserMessageAt,
  );
  if (landed !== null) {
    const reason = landed.snapshot?.state === "merged" ? "merged" : "closed";
    return { lane: "ready", reason, pullRequest: landed };
  }
  const planReady = thread.interactionMode === "plan" && thread.hasActionableProposedPlan;
  return { lane: "needsYou", reason: planReady ? "planReady" : null, pullRequest: null };
}

/** Whether a card in Needs you waits on an answer or holds a result nobody has read. */
function wantsAttention(thread: EnvironmentThreadShell): boolean {
  return (
    STATUS_LANES[resolveThreadListRowStatus({ ...thread, connectionPhase: undefined })] ===
      "needsYou" || hasUnseenCompletion(thread)
  );
}

/** Every thread still on the user's plate, by whose turn it is. Snoozed and settled ones are off it. */
export function deriveThreadBoard(
  input: Pick<
    PartitionThreadListInput<EnvironmentThreadShell>,
    "threads" | "now" | "scopedProjectKeys" | "delegatedUnderParent" | "queuedThreadKeys"
  >,
): ThreadBoard<EnvironmentThreadShell> {
  const { pinnedThreads, activeThreads } = partitionThreadList(input);
  const lanes: Record<ThreadBoardLane, ThreadBoardCard<EnvironmentThreadShell>[]> = {
    needsYou: [],
    working: [],
    inReview: [],
    ready: [],
  };
  for (const thread of [...pinnedThreads, ...activeThreads]) {
    const placement = resolveThreadBoardPlacement(thread);
    lanes[placement.lane].push({ ...placement, thread });
  }
  lanes.needsYou.sort(
    (left, right) => Number(wantsAttention(right.thread)) - Number(wantsAttention(left.thread)),
  );
  return lanes;
}
