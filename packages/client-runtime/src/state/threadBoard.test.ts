import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  ThreadPullRequestLink,
  ThreadPullRequestSnapshot,
} from "@t3tools/contracts/threadPullRequest";
import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentThreadShell } from "./models.ts";
import { deriveThreadBoard, resolveThreadBoardPlacement } from "./threadBoard.ts";

const NOW = "2026-04-10T12:00:00.000Z";
const runtime = (status: string) => ({ status }) as EnvironmentThreadShell["runtime"];

function shell(id: string, fields: Partial<EnvironmentThreadShell> = {}): EnvironmentThreadShell {
  const thread: Partial<EnvironmentThreadShell> = {
    id: ThreadId.make(id),
    environmentId: EnvironmentId.make("env-a"),
    projectId: ProjectId.make("project-a"),
    title: id,
    createdAt: "2026-04-10T00:00:00.000Z",
    updatedAt: "2026-04-10T00:00:00.000Z",
    archivedAt: null,
    settledOverride: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: ThreadId.make(id) },
    runtime: null,
    latestRun: null,
    ...fields,
  };
  return thread as EnvironmentThreadShell;
}

function pr(
  number: number,
  snapshot: Partial<ThreadPullRequestSnapshot> | null,
): ThreadPullRequestLink {
  return {
    host: "github.com",
    repository: "acme/web",
    number,
    url: `https://github.com/acme/web/pull/${number}`,
    source: "created",
    linkedAt: "2026-04-10T08:00:00.000Z",
    snapshot: snapshot && {
      state: "open",
      title: "Change",
      headBranch: "feature",
      baseBranch: "main",
      isDraft: false,
      updatedAt: null,
      syncedAt: NOW,
      ...snapshot,
    },
    stack: null,
  };
}

const ready = { checksState: "passing", mergeability: "mergeable" } as const;

describe("resolveThreadBoardPlacement", () => {
  it.each<[string, Partial<EnvironmentThreadShell>, string, string | null]>([
    ["an idle thread is the user's turn", {}, "needsYou", null],
    ["a running thread works", { runtime: runtime("running") }, "working", null],
    [
      "a question outranks a pull request that could merge",
      { hasPendingUserInput: true, runtime: runtime("running"), pullRequests: [pr(1, ready)] },
      "needsYou",
      null,
    ],
    [
      "running outranks an open pull request",
      { runtime: runtime("running"), pullRequests: [pr(1, ready)] },
      "working",
      null,
    ],
    [
      "a lost connection does not move a working thread",
      { runtime: runtime("running"), connectionPhase: "offline" },
      "working",
      null,
    ],
    ["green and mergeable", { pullRequests: [pr(1, ready)] }, "ready", "mergeable"],
    [
      "a required review holds a green pull request",
      { pullRequests: [pr(1, { ...ready, reviewDecision: "review-required" })] },
      "inReview",
      "awaitingReview",
    ],
    [
      "an approval does not outweigh conflicts",
      { pullRequests: [pr(1, { reviewDecision: "approved", mergeability: "conflicting" })] },
      "inReview",
      "conflicts",
    ],
    ["a pull request not read yet", { pullRequests: [pr(1, null)] }, "inReview", "open"],
    [
      "the pull request furthest from merging decides",
      { pullRequests: [pr(1, ready), pr(2, { checksState: "failing" }), pr(3, ready)] },
      "inReview",
      "checksFailing",
    ],
    [
      "a merged pull request does not hide an open one",
      { pullRequests: [pr(1, { state: "merged" }), pr(2, { checksState: "pending" })] },
      "inReview",
      "checksRunning",
    ],
    [
      "everything landed",
      { pullRequests: [pr(1, { state: "merged", mergedAt: "2026-04-10T10:00:00.000Z" })] },
      "ready",
      "merged",
    ],
    [
      "a prompt after the merge starts the next change",
      {
        latestUserMessageAt: "2026-04-10T11:00:00.000Z",
        pullRequests: [pr(1, { state: "merged", mergedAt: "2026-04-10T10:00:00.000Z" })],
      },
      "needsYou",
      null,
    ],
  ])("%s", (_name, fields, lane, reason) => {
    expect(resolveThreadBoardPlacement(shell("a", fields))).toMatchObject({ lane, reason });
  });
});

describe("deriveThreadBoard", () => {
  it("leaves out settled, snoozed and archived threads and puts waiting answers first", () => {
    const board = deriveThreadBoard({
      now: NOW,
      threads: [
        shell("idle", { pinnedAt: NOW }),
        shell("asks", { hasPendingApprovals: true }),
        shell("settled", { settledOverride: "settled" }),
        shell("archived", { archivedAt: NOW }),
        shell("snoozed", {
          snoozedAt: "2026-04-10T09:00:00.000Z",
          snoozedUntil: "2026-04-11T09:00:00.000Z",
        }),
      ],
    });
    expect(board.needsYou.map(({ thread }) => thread.id)).toEqual(["asks", "idle"]);
    expect([...board.working, ...board.inReview, ...board.ready]).toEqual([]);
  });
});
