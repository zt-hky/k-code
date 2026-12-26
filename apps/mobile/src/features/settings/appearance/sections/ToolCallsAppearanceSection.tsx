import { msg, T, useGT, useMessages, type Msg } from "gt-react-native";
import { useAtomValue } from "@effect/atom-react";
import {
  type AgentReplyStyle,
  DEFAULT_AGENT_REPLY_STYLE,
  type ToolCallVisibility,
} from "@t3tools/contracts/settings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { View } from "react-native";

import { AppText as Text } from "../../../../components/ui/AppText";
import { ListChoiceRow } from "../../../../components/ui/ListChoiceRow";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../../state/preferences";
import { useAtomCommand } from "../../../../state/use-atom-command";
import { SettingsSection } from "../../components/SettingsSection";

const TOOL_CALL_VISIBILITY_OPTIONS: ReadonlyArray<{
  readonly value: ToolCallVisibility;
  readonly label: string | Msg;
}> = [
  { value: "showAll", label: msg("Show all") },
  { value: "hideSuccessful", label: msg("Hide successful") },
  { value: "hideAll", label: msg("Hide all") },
  { value: "zen", label: msg({ context: "tool call visibility: only final answers" })`Zen` },
];

const AGENT_REPLY_STYLE_OPTIONS: ReadonlyArray<{
  readonly value: AgentReplyStyle;
  readonly label: string | Msg;
}> = [
  { value: "timeline", label: msg({ context: "agent reply style" })`Timeline` },
  { value: "cards", label: msg({ context: "agent reply style" })`Cards` },
  { value: "trace", label: msg({ context: "agent reply style" })`Trace` },
  { value: "classic", label: msg({ context: "agent reply style" })`Classic` },
];

export function ToolCallsAppearanceSection() {
  const gt = useGT();
  const m = useMessages();
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const preferences = useAtomValue(mobilePreferencesAtom);
  const selected = AsyncResult.isSuccess(preferences)
    ? (preferences.value.toolCallVisibility ?? "showAll")
    : null;
  const replyStyle = AsyncResult.isSuccess(preferences)
    ? (preferences.value.agentReplyStyle ?? DEFAULT_AGENT_REPLY_STYLE)
    : null;

  return (
    <View className="gap-3">
      <SettingsSection title={gt`Tool calls in chat`}>
        {TOOL_CALL_VISIBILITY_OPTIONS.map((option, index) => (
          <ListChoiceRow
            key={option.value}
            label={m(option.label)}
            selected={selected === option.value}
            separated={index > 0}
            disabled={selected === null}
            onPress={() => {
              void savePreferences({ toolCallVisibility: option.value });
            }}
          />
        ))}
      </SettingsSection>
      <Text className="px-2 text-sm text-foreground-muted">
        <T>
          Hide the commands, edits, and searches agents run. Hide successful keeps failures. Zen
          shows only final answers. Approvals, questions, and errors always show.
        </T>
      </Text>
      <SettingsSection title={gt`Reply style`}>
        {AGENT_REPLY_STYLE_OPTIONS.map((option, index) => (
          <ListChoiceRow
            key={option.value}
            label={m(option.label)}
            selected={replyStyle === option.value}
            separated={index > 0}
            disabled={replyStyle === null}
            onPress={() => {
              void savePreferences({ agentReplyStyle: option.value });
            }}
          />
        ))}
      </SettingsSection>
    </View>
  );
}
