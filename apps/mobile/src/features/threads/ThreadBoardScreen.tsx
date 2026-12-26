import { useAtomValue } from "@effect/atom-react";
import {
  deriveThreadBoard,
  THREAD_BOARD_LANE_LABELS,
  THREAD_BOARD_LANES,
  THREAD_BOARD_REASON_LABELS,
  type ThreadBoardLane,
} from "@t3tools/client-runtime/state/thread-board";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { RowPressable } from "../../components/ui/RowPressable";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { scopedProjectKey, scopedThreadKey } from "../../lib/scopedEntities";
import { useProjects } from "../../state/entities";
import { steadyNavigationThreadShellsAtom } from "../../state/threads";
import { useLaunchingThreads } from "../../state/use-pending-new-tasks";
import { useOpenThread } from "./thread-inspector-navigation";
import { threadRowStatusLabel } from "./thread-list-items";
import { useThreadListNow } from "./use-thread-list-now";

export function ThreadBoardScreen() {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  const openThread = useOpenThread();
  const [picked, setPicked] = useState<ThreadBoardLane | null>(null);
  const threads = useLaunchingThreads(useAtomValue(steadyNavigationThreadShellsAtom));
  const now = useThreadListNow(threads);
  const projectTitles = new Map(
    useProjects().map((project) => [
      scopedProjectKey(project.environmentId, project.id),
      project.title,
    ]),
  );
  const board = deriveThreadBoard({ threads, now });
  const lane =
    picked ?? THREAD_BOARD_LANES.find((candidate) => board[candidate].length > 0) ?? "needsYou";

  return (
    <ScreenScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
    >
      <View className="px-5 pb-2 pt-3">
        <SegmentedControl
          options={THREAD_BOARD_LANES.map((value) => ({
            value,
            label: `${m(THREAD_BOARD_LANE_LABELS[value])} ${board[value].length}`,
          }))}
          selected={lane}
          onSelect={setPicked}
          role="tab"
        />
      </View>
      {board[lane].length === 0 ? (
        <EmptyState variant="plain" title={gt`Nothing here`} detail="" />
      ) : (
        board[lane].map(({ thread, reason, pullRequest }) => {
          const status = resolveThreadListRowStatus(thread);
          const entry = threadRowStatusLabel(status, {
            goalActive: thread.goal?.status === "active",
            unread: status === "ready" && hasUnseenCompletion(thread),
          });
          const label = reason === null ? entry?.label : THREAD_BOARD_REASON_LABELS[reason];
          const detail = [
            projectTitles.get(scopedProjectKey(thread.environmentId, thread.projectId)),
            label ? m(label) : null,
            pullRequest ? `#${pullRequest.number}` : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <RowPressable
              key={scopedThreadKey(thread.environmentId, thread.id)}
              accessibilityRole="button"
              onPress={() =>
                openThread({ environmentId: thread.environmentId, threadId: thread.id })
              }
              className="px-5 py-3"
            >
              <Text numberOfLines={2} className="text-base text-foreground">
                {thread.title}
              </Text>
              <Text numberOfLines={1} className="text-sm text-foreground-muted">
                {detail}
              </Text>
            </RowPressable>
          );
        })
      )}
    </ScreenScrollView>
  );
}
