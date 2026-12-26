import { formatOmpTokens, parseOmpThresholdInput } from "@t3tools/client-runtime/ompCompaction";
import { useGT } from "gt-react";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useState } from "react";

import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { useCompactModeLabel } from "./OmpCompactNow";
import { CompactIconButton, CompactInfoTip, CompactRow } from "./OmpCompactParts";
import { OMP_COMPACT_MODES, type OmpCompactMode } from "./ompCompactModes";
import { asStringList } from "./ompSettings.logic";
import type { OmpSettingsState } from "./useOmpSettings";

const DEFAULT_ORDER: ReadonlyArray<OmpCompactMode> = [
  "remote",
  "handoff",
  "snapcompact",
  "spotlight",
  "shake",
  "smolscan",
  "soft",
];
const DEFAULT_IDLE_ORDER: ReadonlyArray<OmpCompactMode> = ["spotlight", "shake"];

function isMode(value: string): value is OmpCompactMode {
  return (OMP_COMPACT_MODES as readonly string[]).includes(value);
}

function MethodOrder(props: {
  readonly label: string;
  readonly info: string;
  readonly value: ReadonlyArray<OmpCompactMode>;
  readonly onChange: (next: ReadonlyArray<OmpCompactMode>) => void;
}) {
  const { value } = props;
  const gt = useGT();
  const labelOf = useCompactModeLabel();
  const disabled = OMP_COMPACT_MODES.filter((mode) => !value.includes(mode));
  const move = (index: number, by: -1 | 1) => {
    const next = [...value];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(index + by, 0, item);
    props.onChange(next);
  };
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center gap-1 text-sm">
        {props.label}
        <CompactInfoTip label={props.label}>{props.info}</CompactInfoTip>
      </span>
      <ol aria-label={props.label} className="flex flex-col gap-1">
        {value.map((mode, index) => (
          <li
            key={mode}
            className="flex items-center gap-2 rounded-lg border border-input px-2.5 py-1 text-sm"
          >
            <span className="flex-1">{labelOf(mode)}</span>
            <CompactIconButton
              label={gt`Move ${{ method: labelOf(mode) }} up`}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              <ArrowUpIcon className="size-4" />
            </CompactIconButton>
            <CompactIconButton
              label={gt`Move ${{ method: labelOf(mode) }} down`}
              disabled={index === value.length - 1}
              onClick={() => move(index, 1)}
            >
              <ArrowDownIcon className="size-4" />
            </CompactIconButton>
            <Switch
              size="sm"
              checked
              aria-label={gt`Use ${{ method: labelOf(mode) }}`}
              onCheckedChange={() => props.onChange(value.filter((entry) => entry !== mode))}
            />
          </li>
        ))}
        {disabled.map((mode) => (
          <li
            key={mode}
            className="flex items-center gap-2 rounded-lg border border-dashed border-input px-2.5 py-1 text-muted-foreground text-sm"
          >
            <span className="flex-1">{labelOf(mode)}</span>
            <Switch
              size="sm"
              checked={false}
              aria-label={gt`Use ${{ method: labelOf(mode) }}`}
              onCheckedChange={() => props.onChange([...value, mode])}
            />
          </li>
        ))}
      </ol>
    </div>
  );
}

function NumberField(props: {
  readonly label: string;
  readonly info: string;
  readonly value: number;
  readonly suffix: string;
  readonly tokens?: boolean;
  readonly onCommit: (value: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = props.tokens === true ? formatOmpTokens(props.value) : String(props.value);
  const submit = () => {
    if (text === null) return;
    setText(null);
    const parsed = parseOmpThresholdInput(text);
    if (parsed === null || parsed.unit !== "tokens") return;
    if (parsed.value !== props.value) props.onCommit(parsed.value);
  };
  return (
    <CompactRow label={props.label} info={props.info}>
      <Input
        size="compact"
        font="mono"
        className="w-24"
        aria-label={props.label}
        value={text ?? shown}
        onFocus={() => setText(shown)}
        onChange={(event) => setText(event.target.value)}
        onBlur={submit}
        onKeyDown={(event) => {
          if (event.key === "Enter") submit();
          if (event.key === "Escape") setText(null);
        }}
      />
      <span className="w-8 text-muted-foreground text-xs">{props.suffix}</span>
    </CompactRow>
  );
}

export function OmpCompactAdvanced(props: { readonly settings: OmpSettingsState }) {
  const { settings } = props;
  const gt = useGT();
  const value = (key: string) => settings.settings?.get(key)?.value;
  const flag = (key: string, fallback: boolean) => {
    const raw = value(key);
    return typeof raw === "boolean" ? raw : fallback;
  };
  const number = (key: string, fallback: number) => {
    const raw = value(key);
    return typeof raw === "number" ? raw : fallback;
  };
  const order = (key: string, fallback: ReadonlyArray<OmpCompactMode>) => {
    const raw = value(key);
    return raw === undefined ? fallback : asStringList(raw).filter(isMode);
  };
  const toggle = (key: string, label: string, info: string, fallback: boolean) => (
    <CompactRow label={label} info={info}>
      <Switch
        checked={flag(key, fallback)}
        aria-label={label}
        onCheckedChange={(checked) => void settings.set(key, checked)}
      />
    </CompactRow>
  );
  const tokens = gt`tok`;
  const seconds = gt`sec`;

  return (
    <div className="flex flex-col gap-1">
      <MethodOrder
        label={gt`Method order`}
        info={gt`omp tries the enabled methods top to bottom and moves on when one is unavailable or fails.`}
        value={order("compaction.methodOrder", DEFAULT_ORDER)}
        onChange={(next) => void settings.set("compaction.methodOrder", [...next])}
      />
      {toggle(
        "compaction.midTurnEnabled",
        gt`Check during a turn`,
        gt`Also compacts between tool calls, before the next request, instead of only after a turn.`,
        true,
      )}
      {toggle(
        "compaction.asyncEnabled",
        gt`Prepare in the background`,
        gt`Starts the summary shortly before the point is reached so the turn is not held up.`,
        true,
      )}
      {toggle(
        "compaction.autoContinue",
        gt`Continue after compacting`,
        gt`Resumes the work on its own once an automatic compaction finishes.`,
        true,
      )}
      <NumberField
        label={gt`Keep recent`}
        info={gt`Tokens of the newest messages that are kept word for word.`}
        value={number("compaction.keepRecentTokens", 20_000)}
        suffix={tokens}
        tokens
        onCommit={(next) => void settings.set("compaction.keepRecentTokens", next)}
      />
      <NumberField
        label={gt`Spotlight target`}
        info={gt`The size Spotlight trims the context down to.`}
        value={number("compaction.spotlightTargetTokens", 64_000)}
        suffix={tokens}
        tokens
        onCommit={(next) => void settings.set("compaction.spotlightTargetTokens", next)}
      />
      {toggle(
        "compaction.idleEnabled",
        gt`Compact when idle`,
        gt`Compacts a large context after you step away, before the prompt cache goes cold.`,
        true,
      )}
      {flag("compaction.idleEnabled", true) ? (
        <div className="flex flex-col gap-1 ps-3">
          <NumberField
            label={gt`Idle above`}
            info={gt`Idle compaction only runs when the context is at least this big.`}
            value={number("compaction.idleThresholdTokens", 200_000)}
            suffix={tokens}
            tokens
            onCommit={(next) => void settings.set("compaction.idleThresholdTokens", next)}
          />
          <NumberField
            label={gt`Idle after`}
            info={gt`How long the thread must sit idle first.`}
            value={number("compaction.idleTimeoutSeconds", 300)}
            suffix={seconds}
            onCommit={(next) => void settings.set("compaction.idleTimeoutSeconds", next)}
          />
          <MethodOrder
            label={gt`Idle method order`}
            info={gt`The methods idle compaction tries, in order.`}
            value={order("compaction.idleMethodOrder", DEFAULT_IDLE_ORDER)}
            onChange={(next) => void settings.set("compaction.idleMethodOrder", [...next])}
          />
        </div>
      ) : null}
      {toggle(
        "compaction.handoffSaveToDisk",
        gt`Save handoff documents`,
        gt`Writes each automatic handoff to a markdown file next to the session.`,
        false,
      )}
      <NumberField
        label={gt`Handoff time limit`}
        info={gt`Fails a handoff that runs longer than this and tries the next method. 0 means no limit.`}
        value={number("compaction.handoffTimeoutSeconds", 0)}
        suffix={seconds}
        onCommit={(next) => void settings.set("compaction.handoffTimeoutSeconds", next)}
      />
      {toggle(
        "compaction.supersedeReads",
        gt`Drop outdated file reads`,
        gt`Removes a file read once the file has been read or changed again.`,
        true,
      )}
      {toggle(
        "compaction.dropUseless",
        gt`Drop empty tool results`,
        gt`Removes results that found nothing, such as searches without matches, once they were used.`,
        true,
      )}
    </div>
  );
}
