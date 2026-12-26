import { useAtomValue } from "@effect/atom-react";
import {
  deriveThreadBoard,
  THREAD_BOARD_LANE_LABELS,
  THREAD_BOARD_LANES,
  THREAD_BOARD_REASON_LABELS,
  type ThreadBoardLane,
} from "@t3tools/client-runtime/state/thread-board";
import { msg } from "gt-i18n";
import { useMemo, useState } from "react";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { openAppLink } from "../../navigation/rootNavigation.ts";
import { useThreadListNow } from "../../state/threadList.ts";
import { launchingChatsAtom, withLaunchingThreads } from "../../state/threadOutbox.ts";
import { environmentProjects, steadyNavigationThreadShellsAtom } from "../../state/threads.ts";
import { useListBottomPadding } from "../../ui/bottomInsets.ts";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { SegmentedControl } from "../../ui/SegmentedControl.tsx";
import { useTheme } from "../../ui/theme.ts";
import { ListMessage } from "../forge/ForgeUI.tsx";
import { threadCardStatus } from "./ThreadListRow.tsx";

export function ThreadBoardScreen() {
  const theme = useTheme();
  const m = useMessages();
  const listBottomPadding = useListBottomPadding(28);
  const shells = useAtomValue(steadyNavigationThreadShellsAtom);
  const launching = useAtomValue(launchingChatsAtom);
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const threads = useMemo(() => withLaunchingThreads(shells, launching), [shells, launching]);
  const now = useThreadListNow(threads);
  const board = useMemo(() => deriveThreadBoard({ threads, now }), [threads, now]);
  const projectTitles = useMemo(
    () =>
      new Map(projects.map((project) => [`${project.environmentId}:${project.id}`, project.title])),
    [projects],
  );
  const [picked, setPicked] = useState<ThreadBoardLane | null>(null);
  const lane =
    picked ?? THREAD_BOARD_LANES.find((candidate) => board[candidate].length > 0) ?? "needsYou";

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar title={{ text: m(msg("Board")) }} />
      <ScrollPage lazy paddingBottom={listBottomPadding}>
        <View
          key="lanes"
          layout={{ paddingLeft: 20, paddingRight: 20, paddingTop: 12, paddingBottom: 8 }}
        >
          <SegmentedControl
            options={THREAD_BOARD_LANES.map((value) => ({
              value,
              label: `${m(THREAD_BOARD_LANE_LABELS[value])} ${board[value].length}`,
            }))}
            selected={lane}
            onSelect={setPicked}
          />
        </View>
        {board[lane].length === 0 ? (
          <ListMessage key="empty" icon="square.grid.2x2" title={m(msg("Nothing here"))} />
        ) : (
          board[lane].map(({ thread, reason, pullRequest }) => {
            const status =
              reason === null
                ? threadCardStatus(thread, null, { selected: false }).entry?.label
                : THREAD_BOARD_REASON_LABELS[reason];
            return (
              <Pressable
                key={`${thread.environmentId}:${thread.id}`}
                onPress={() =>
                  openAppLink({
                    kind: "thread",
                    environmentId: thread.environmentId,
                    threadId: thread.id,
                  })
                }
                layout={{
                  gap: 2,
                  paddingLeft: 20,
                  paddingRight: 20,
                  paddingTop: 10,
                  paddingBottom: 10,
                }}
              >
                <Text fontSize={17} color={theme.foreground} numberOfLines={2}>
                  {thread.title || m(msg("Untitled thread"))}
                </Text>
                <Text fontSize={13} color={theme.muted} numberOfLines={1}>
                  {[
                    projectTitles.get(`${thread.environmentId}:${thread.projectId}`),
                    status === undefined ? undefined : m(status),
                    pullRequest === null ? undefined : `#${pullRequest.number}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </Pressable>
            );
          })
        )}
      </ScrollPage>
    </View>
  );
}
