import {
  workEntryIconName,
  type WorkEntryIconName,
} from "@t3tools/client-runtime/work-log/entry-icon";
import { toolCallLines } from "@t3tools/client-runtime/work-log/item-detail";
import { liveThoughtLine } from "@t3tools/client-runtime/work-log/presentation";
import { classifyTurnItemActivity } from "@t3tools/client-runtime/mods/turn-item-activity";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { PET_BUBBLE, PET_BUBBLE_SIZE, PETS_ID, resolveModSettings } from "@t3tools/shared/mods";
import { useGT, useMessages } from "gt-react";

import { useClientSettings } from "~/hooks/useSettings";
import { useTheme } from "~/hooks/useTheme";
import { workLogEntryFromProjectedItem } from "~/session-logic";
import {
  useAssistantMessageText,
  useQuietThreadVisibleTurnItemsValue,
  useReasoningText,
} from "~/state/entities";
import { textDirection } from "~/textDirection";
import { liveWorkEntryLabel } from "../chat/MessagesTimeline.logic";
import { WorkEntryIcon } from "../chat/TimelineToolActivityIcon";
import { lookStyle, type PetLook } from "./petLook";
import { sliceThoughtPreviewSource, workEntryToolName } from "../chat/TimelineWorkEntryRow.logic";

/** Longer words never fit two lines of the bubble. */
const MAX_TEXT = 160;

/** Which side of the pet the bubble is on, and where along its width the pet stands, 0 to 1. */
export interface BubbleSide {
  readonly below: boolean;
  readonly lean: number;
}

export const CENTERED_ABOVE: BubbleSide = { below: false, lean: 0.5 };

/** Small moves of `lean` cannot be seen, so they do not count as another side. */
export const sameSide = (a: BubbleSide | null, b: BubbleSide | null) =>
  a === b || (a !== null && b !== null && a.below === b.below && Math.abs(a.lean - b.lean) < 0.02);

export type BubbleMode = "icon" | "text" | "call";

/** How much the bubble says, or null when the user wants none. */
export function useBubbleMode(): BubbleMode | null {
  const saved = useClientSettings((settings) => settings.modSettings[PETS_ID]);
  const mode = resolveModSettings([PET_BUBBLE], saved)[PET_BUBBLE.key];
  return mode === "icon" || mode === "text" || mode === "call" ? mode : null;
}

/** The agent's step on screen: the last one of the current run. */
function lastStep(
  rows: ReadonlyArray<ThreadStructureVisibleTurnItem>,
): ThreadStructureVisibleTurnItem | null {
  const runId = rows.at(-1)?.item.runId ?? null;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (row.item.runId !== runId || row.item.type === "user_message") return null;
    if (classifyTurnItemActivity(row.item) !== null || row.item.type === "todo_list") return row;
  }
  return null;
}

/** Folders above the last one say little in so small a place. */
const shortPaths = (text: string) =>
  text.replace(/(?:[a-z]:)?(?:[\\/][^\s\\/'"`]+){3,}/gi, (path) =>
    path.split(/[\\/]/).slice(-2).join("/"),
  );

function argumentsText(item: OrchestrationV2ProjectedTurnItem["item"]): string {
  switch (item.type) {
    case "command_execution":
      return item.input;
    case "file_change":
      return item.changes?.map((change) => change.path).join(", ") || item.fileName;
    case "file_search":
      return item.pattern ?? "";
    case "web_search":
      return item.patterns?.join(", ") ?? "";
    case "subagent":
      return item.title ?? item.prompt;
    case "dynamic_tool": {
      const { args, argsText } = toolCallLines({ args: item.input });
      if (args === null) return argsText ?? "";
      return args.length === 1
        ? args[0]!.text
        : args.map(({ key, text }) => `${key}: ${text}`).join("  ");
    }
    default:
      return "";
  }
}

interface PetStep {
  readonly icon: WorkEntryIconName;
  readonly tool: string | null;
  readonly text: string;
}

function usePetStep(threadRef: ScopedThreadRef | null, withArguments: boolean): PetStep {
  const gt = useGT();
  const m = useMessages();
  const row = useQuietThreadVisibleTurnItemsValue(threadRef, lastStep);
  const item = row?.item;
  const thought = useReasoningText(threadRef, item?.type === "reasoning" ? item.id : undefined);
  const reply = useAssistantMessageText(
    threadRef,
    item?.type === "assistant_message" ? item.id : undefined,
  );
  if (!row || !item || item.type === "reasoning") {
    const line = liveThoughtLine(thought ?? "", sliceThoughtPreviewSource);
    return { icon: "brain", tool: null, text: line || gt`Thinking` };
  }
  if (item.type === "assistant_message") {
    const line = liveThoughtLine(reply ?? "", sliceThoughtPreviewSource);
    return { icon: "message-circle", tool: null, text: line || gt`Writing` };
  }
  const entry = workLogEntryFromProjectedItem({ ...row, item }, m);
  const tool = withArguments ? workEntryToolName(entry) : null;
  const isBareCommand = item.type === "command_execution" && !item.description?.trim();
  return {
    icon: workEntryIconName(entry),
    tool,
    text: shortPaths(
      tool === null && !isBareCommand
        ? liveWorkEntryLabel(entry, undefined, item.status === "running", m)
        : argumentsText(item),
    ),
  };
}

/**
 * What the agent thinks or does, beside the pet. K-code draws it, so a pet's own page never sees a
 * word of the thread. Its look is inline because the pet's own window has none of the app's styles.
 */
export function PetBubble({
  threadRef,
  mode,
  side: { below, lean },
  look,
}: {
  readonly threadRef: ScopedThreadRef | null;
  readonly mode: BubbleMode;
  readonly side: BubbleSide;
  readonly look: PetLook;
}) {
  const { icon, tool, text } = usePetStep(threadRef, mode === "call");
  const dark = useTheme().resolvedTheme === "dark";
  const words = text.slice(0, MAX_TEXT).trim().replace(/\s+/g, " ");
  return (
    <div
      aria-hidden
      style={{
        ...PET_BUBBLE_SIZE,
        boxSizing: "border-box",
        padding: "4px 6px",
        display: "flex",
        alignItems: below ? "flex-start" : "flex-end",
        pointerEvents: "none",
      }}
    >
      {/* The two gaps share the free width, so the bubble leans to the pet and never leaves its box. */}
      <span style={{ flex: `${lean} 0 0px` }} />
      <span
        data-pet-bubble=""
        style={{
          ...lookStyle(look),
          display: "flex",
          alignItems: "center",
          gap: 6,
          minWidth: 0,
          padding: mode === "icon" ? 6 : "5px 10px",
          borderRadius: look.pixel ? 2 : 14,
          border: look.pixel
            ? "2px solid var(--kp-ink)"
            : `1.5px solid color-mix(in srgb, ${dark ? "var(--kp-main)" : "var(--kp-ink)"} 45%, transparent)`,
          background: `color-mix(in srgb, var(--kp-main) 9%, ${dark ? "#1d212a" : "#fff"})`,
          color: dark ? "#e6e9f0" : "#1f2937",
          boxShadow: "0 2px 8px rgb(0 0 0 / 0.18)",
          font: "500 12px/1.35 Inter, system-ui, sans-serif",
        }}
      >
        <span
          className="[&_svg]:size-4"
          style={{
            display: "flex",
            flex: "none",
            color: `color-mix(in srgb, var(--kp-main) 65%, ${dark ? "white" : "var(--kp-ink)"})`,
          }}
        >
          <WorkEntryIcon name={icon} className="size-4" />
        </span>
        {mode === "icon" || (words === "" && tool === null) ? null : (
          <span
            dir={textDirection(words)}
            style={{
              display: "-webkit-box",
              WebkitBoxOrient: "vertical",
              WebkitLineClamp: 2,
              overflow: "hidden",
              overflowWrap: "anywhere",
            }}
          >
            {tool === null ? null : (
              <span style={{ fontFamily: "ui-monospace, monospace", opacity: 0.7 }}>{tool} </span>
            )}
            {words}
          </span>
        )}
      </span>
      <span style={{ flex: `${1 - lean} 0 0px` }} />
    </div>
  );
}
