import { useState, type CSSProperties, type ReactNode } from "react";
import { msg, useGT, useMessages } from "gt-react";
import {
  ArrowUpIcon,
  BanIcon,
  BotIcon,
  BrainIcon,
  ChevronDownIcon,
  PencilIcon,
  PowerOffIcon,
  TerminalIcon,
} from "lucide-react";
import {
  AGENT_EFFECT_PRESET_IDS,
  AGENT_EFFECT_SPEED_SCALE,
  applyAgentEffectPreset,
  matchingAgentEffectPreset,
  paintedStatusWords,
  statusWordsFor,
  type AgentEffectPresetId,
  type AgentStatusPhase,
} from "@t3tools/client-runtime/agent-effects";
import {
  AgentEffectFrame,
  AgentEffectGlyph,
  AgentEffectPalette,
  AgentEffectReveal,
  AgentEffectSpeed,
  AgentEffectSubagentStyle,
  AgentEffectTextEffect,
  AgentEffectThinkingStyle,
  AgentEffectVerbs,
  AGENT_EFFECT_CUSTOM_VERBS_MAX_LENGTH,
  DEFAULT_UNIFIED_SETTINGS,
  MAX_AGENT_EFFECT_EDGE_WIDTH,
  type AgentEffectsSettings,
} from "@t3tools/contracts/settings";
import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { AgentGlyph, AgentStatusWord } from "../chat/AgentStatus";
import { ComposerSurface, composerMainSurfaceClassName } from "../chat/ComposerSurface";
import { OmpInfo } from "../omp/ompUi";
import { Button } from "../ui/button";
import { DraftInput } from "../ui/draft-input";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const PALETTE_LABELS: Record<AgentEffectPalette, string> = {
  accent: msg("Theme accent"),
  provider: msg("Provider accent"),
  graphite: msg("Graphite"),
  blue: msg("Blue"),
  teal: msg("Teal"),
  green: msg("Green"),
  amber: msg("Amber"),
  clay: msg("Clay"),
  rose: msg("Rose"),
  violet: msg("Violet"),
  custom: msg("Your color"),
};

const FRAME_LABELS: Record<AgentEffectFrame, string> = {
  light: msg("Passing light"),
  breathe: msg("Breathe"),
  still: msg("Still"),
  off: msg("Off"),
};

const SPEED_LABELS: Record<AgentEffectSpeed, string> = {
  slow: msg("Slow"),
  normal: msg("Normal"),
  fast: msg("Fast"),
};

const THINKING_LABELS: Record<AgentEffectThinkingStyle, string> = {
  shimmer: msg("Shimmer"),
  scan: msg("Scan"),
  breathe: msg("Breathe"),
  still: msg("Still"),
  off: msg("Off"),
};

const SUBAGENT_LABELS: Record<AgentEffectSubagentStyle, string> = {
  comet: msg("Comet"),
  orbit: msg("Orbit"),
  twin: msg("Twin"),
  ring: msg("Ring"),
  pulse: msg("Pulse"),
  off: msg("Off"),
};

const GLYPH_LABELS: Record<AgentEffectGlyph, string> = {
  bloom: msg("Bloom"),
  asterisk: msg("Asterisk"),
  orbit: msg("Orbit"),
  bars: msg("Wave bars"),
  braille: msg("Braille"),
  spark: msg("Spark"),
  claude: msg("Claude"),
  gemini: msg("Gemini"),
  antigravity: msg("Antigravity"),
  dots: msg("Typing dots"),
  dot: msg("Breathing dot"),
  none: msg("None"),
};

const VERB_LABELS: Record<AgentEffectVerbs, string> = {
  off: msg("Original"),
  plain: msg("Plain"),
  playful: msg("Playful"),
  craft: msg("Craft"),
  custom: msg("Your words"),
};

const TEXT_EFFECT_LABELS: Record<AgentEffectTextEffect, string> = {
  style: msg("Same as labels"),
  jump: msg("Letter jump"),
  lift: msg("Letter lift"),
  ripple: msg("Letter ripple"),
  swing: msg("Swing"),
  flip: msg("Flip"),
  rise: msg("Roll up"),
  blur: msg("Blur in"),
  typewriter: msg("Typewriter"),
  none: msg("None"),
};

const REVEAL_LABELS: Record<AgentEffectReveal, string> = {
  droplet: msg("Droplet"),
  caret: msg("Caret"),
  fade: msg("Fade"),
  none: msg("None"),
};

const PRESET_LABELS: Record<AgentEffectPresetId, string> = {
  kcode: msg("K-code"),
  claude: msg("Claude-like"),
  gemini: msg("Gemini-like"),
  minimal: msg("Minimal"),
  playful: msg("Playful"),
  terminal: msg("Terminal"),
  off: msg("Off"),
};

/** A small composer in the effect color; what is left out follows the settings in effect. */
function EffectSample(props: { frame?: AgentEffectFrame; glow?: number; edge?: number }) {
  const style: Record<string, string> = {};
  if (props.glow !== undefined) style["--agent-live-glow"] = String(props.glow);
  if (props.edge !== undefined) style["--agent-live-edge"] = `${props.edge}px`;
  return (
    <span aria-hidden className="agent-effect-sample mx-1" data-frame={props.frame} style={style}>
      {props.frame === "light" ? (
        <>
          <i />
          <i />
        </>
      ) : null}
    </span>
  );
}

function PaletteSwatch({ palette }: { palette: AgentEffectPalette }) {
  return <span aria-hidden data-agent-palette={palette} className="agent-live-swatch" />;
}

function RowTitle({ title, tip }: { title: string; tip: string }) {
  const gt = useGT();
  return (
    <span className="inline-flex items-center gap-1">
      {title}
      <OmpInfo text={tip} label={gt`About ${{ title }}`} />
    </span>
  );
}

interface EffectOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly preview: ReactNode;
}

/** An option's name with the effect itself running beside it. */
function EffectOptionLine({ option }: { option: EffectOption<string> }) {
  return (
    <span
      ref={observeVisibleAnimation}
      className="flex min-w-0 flex-1 items-center justify-between gap-6"
    >
      <span className="truncate">{option.label}</span>
      <span aria-hidden className="flex shrink-0 items-center">
        {option.preview}
      </span>
    </span>
  );
}

/** A dropdown whose trigger and list both show each effect running, not only its name. */
function EffectSelect<T extends string>(props: {
  label: string;
  value: T | null;
  /** Shown when the value matches none of the options. */
  placeholder?: string;
  options: ReadonlyArray<EffectOption<T>>;
  onChange: (value: T) => void;
}) {
  const { options, onChange } = props;
  const selected = options.find((option) => option.value === props.value);
  return (
    <Select
      value={props.value}
      onValueChange={(next) => {
        const picked = options.find((option) => option.value === next);
        if (picked) onChange(picked.value);
      }}
    >
      <SelectTrigger size="sm" className="w-full min-w-0 sm:w-64" aria-label={props.label}>
        {selected ? (
          <EffectOptionLine option={selected} />
        ) : (
          <span className="flex-1 truncate text-muted-foreground">{props.placeholder}</span>
        )}
      </SelectTrigger>
      <SelectPopup align="end" alignItemWithTrigger={false}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            <EffectOptionLine option={option} />
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

function EffectSlider(props: {
  id: string;
  label: string;
  value: number;
  max: number;
  step: number;
  unit: string;
  sample: ReactNode;
  onChange: (value: number) => void;
}) {
  const ratio = props.value / props.max;
  const style = {
    "--settings-slider-progress": `${ratio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - ratio}rem`,
  } as CSSProperties;
  return (
    <div className="flex w-full items-center gap-3 sm:w-68">
      {props.sample}
      <output
        className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
        htmlFor={props.id}
      >
        {props.value}
        {props.unit}
      </output>
      <input
        aria-label={props.label}
        className="settings-slider min-w-0 flex-1"
        id={props.id}
        max={props.max}
        min={0}
        onChange={(event) => {
          const value = Number(event.currentTarget.value);
          if (Number.isInteger(value) && value >= 0 && value <= props.max) props.onChange(value);
        }}
        step={props.step}
        style={style}
        type="range"
        value={props.value}
      />
    </div>
  );
}

function PreviewStatusRow(props: {
  phase: AgentStatusPhase;
  effects: AgentEffectsSettings;
  suffix?: string;
}) {
  const gt = useGT();
  const { effects } = props;
  const original = props.phase === "thinking" ? gt`Thinking` : gt`Working`;
  const words = paintedStatusWords(effects, props.phase, original);
  const ownWordEffect = words.length > 0 && effects.textEffect !== "style";
  return (
    <div className="flex items-center gap-2 text-muted-foreground">
      <span className="flex size-4 shrink-0 items-center justify-center">
        {effects.glyph !== "none" ? (
          <AgentGlyph glyph={effects.glyph} />
        ) : props.phase === "thinking" ? (
          <BrainIcon className="agent-live-icon size-4" />
        ) : null}
      </span>
      <span className={cn("tabular-nums", !ownWordEffect && "agent-live-label")}>
        {words.length > 0 ? (
          <AgentStatusWord
            words={words}
            seed={`preview:${props.phase}`}
            startedAtMs={null}
            textEffect={effects.textEffect}
          />
        ) : (
          original
        )}
        {props.suffix ? (
          <span className={ownWordEffect ? "agent-live-label" : undefined}> {props.suffix}</span>
        ) : null}
      </span>
    </div>
  );
}

/**
 * The live surfaces at their running state, so each setting shows its effect as it changes. It
 * stays at the top of the page while the section's settings scroll under it, except on screens
 * too short to spare the room.
 */
function AgentEffectsPreview({ effects }: { effects: AgentEffectsSettings }) {
  const gt = useGT();
  return (
    <div
      ref={observeVisibleAnimation}
      aria-hidden
      className="@container top-3 z-20 bg-background text-sm shadow-sm [@media(min-height:32rem)]:sticky"
    >
      <div className="grid items-center gap-x-8 gap-y-5 px-4 pt-4 pb-6 @xl:grid-cols-2 @xl:py-5 @xl:pe-8">
        <div className="flex min-w-0 flex-col gap-2">
          <PreviewStatusRow phase="thinking" effects={effects} />
          <PreviewStatusRow phase="working" effects={effects} suffix={gt`for 42s`} />
          <div className="flex items-center gap-2">
            <span className="agent-live-orb relative inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted ring-2 ring-background">
              <BotIcon className="size-3.5 text-muted-foreground" />
            </span>
            <span className="font-medium">{gt`reviewer`}</span>
            <TerminalIcon className="agent-live-icon size-3.5 shrink-0" />
            <span className="agent-live-label min-w-0 truncate">{gt`Running the tests`}</span>
            <span className="agent-live-spinner size-3.5 shrink-0" />
          </div>
          <div className="chat-markdown text-sm [&>p]:m-0" data-streaming>
            <p>{gt`Wiring the handler into the router`}</p>
          </div>
        </div>
        <ComposerSurface.Shell>
          <div className="relative">
            <div className={composerMainSurfaceClassName()}>
              <div className="flex h-14 items-start justify-between rounded-2xl px-4 py-3 @xl:h-20">
                <span className="text-muted-foreground">{gt`Ask anything...`}</span>
                <span className="flex size-7 items-center justify-center self-end rounded-full bg-primary text-primary-foreground">
                  <ArrowUpIcon className="size-4" />
                </span>
              </div>
            </div>
            <ComposerSurface.AgentGlow active />
          </div>
        </ComposerSurface.Shell>
      </div>
    </div>
  );
}

function ColorPick(props: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="relative inline-flex size-7 cursor-pointer items-center justify-center pointer-coarse:size-11">
      <input
        type="color"
        aria-label={props.label}
        value={props.value}
        onChange={(event) => props.onChange(event.currentTarget.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
      <span
        aria-hidden
        className="size-6 rounded-full ring-1 ring-foreground/20 ring-inset forced-color-adjust-none"
        style={{ backgroundColor: props.value }}
      />
    </label>
  );
}

export function AgentEffectsSection() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const effects = settings.agentEffects;
  const defaults = DEFAULT_UNIFIED_SETTINGS.agentEffects;
  const update = (patch: Partial<AgentEffectsSettings>) =>
    updateSettings({ agentEffects: { ...effects, ...patch } });
  const isDefault = JSON.stringify(effects) === JSON.stringify(defaults);
  const activePreset = matchingAgentEffectPreset(effects);
  const search = searchableSetting;

  return (
    <SettingsSection id="agent-effects-section" title={gt`Agent effects`}>
      <SettingsRow
        {...search("agent-effects")}
        title={
          <RowTitle
            title={search("agent-effects").title}
            tip={gt`Light up the composer, status words and labels while the agent works.`}
          />
        }
        resetAction={
          isDefault ? null : (
            <SettingResetButton
              ariaLabel={gt`Reset agent effects to default`}
              onClick={() => updateSettings({ agentEffects: defaults })}
            />
          )
        }
        control={
          <Switch
            checked={effects.enabled}
            onCheckedChange={(checked) => update({ enabled: Boolean(checked) })}
            aria-label={gt`Agent effects`}
          />
        }
      />
      {effects.enabled ? <AgentEffectsPreview effects={effects} /> : null}
      <SettingsRow
        {...search("agent-effects-presets")}
        control={
          <EffectSelect
            label={gt`Presets`}
            value={activePreset}
            placeholder={gt`Your mix`}
            onChange={(id) => updateSettings({ agentEffects: applyAgentEffectPreset(effects, id) })}
            options={AGENT_EFFECT_PRESET_IDS.map((id) => {
              const preset = applyAgentEffectPreset(effects, id);
              return {
                value: id,
                label: m(PRESET_LABELS[id]),
                preview: preset.enabled ? (
                  <span data-agent-palette={preset.palette} className="flex items-center gap-1.5">
                    <AgentGlyph glyph={preset.glyph} />
                    <PaletteSwatch palette={preset.palette} />
                  </span>
                ) : (
                  <PowerOffIcon aria-hidden className="size-4 text-muted-foreground" />
                ),
              };
            })}
          />
        }
      />
      {effects.enabled ? (
        <>
          <SettingsRow
            {...search("agent-effects-palette")}
            title={
              <RowTitle
                title={search("agent-effects-palette").title}
                tip={gt`The one color every effect is drawn in. Theme accent follows the app theme, and provider accent follows the provider running the thread.`}
              />
            }
            control={
              <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
                {effects.palette === "custom" ? (
                  <>
                    <ColorPick
                      label={gt`Color on light themes`}
                      value={effects.customColors[0]}
                      onChange={(color) =>
                        update({ customColors: [color, effects.customColors[1]] })
                      }
                    />
                    <ColorPick
                      label={gt`Color on dark themes`}
                      value={effects.customColors[1]}
                      onChange={(color) =>
                        update({ customColors: [effects.customColors[0], color] })
                      }
                    />
                  </>
                ) : null}
                <EffectSelect
                  label={gt`Effect color`}
                  value={effects.palette}
                  onChange={(palette) => update({ palette })}
                  options={AgentEffectPalette.literals.map((palette) => ({
                    value: palette,
                    label: m(PALETTE_LABELS[palette]),
                    preview: <PaletteSwatch palette={palette} />,
                  }))}
                />
              </div>
            }
          />
          <SettingsRow
            {...search("agent-effects-frame")}
            title={
              <RowTitle
                title={search("agent-effects-frame").title}
                tip={gt`What the composer does while the agent works. Passing light crosses the top edge, returns along the bottom, then rests.`}
              />
            }
            control={
              <EffectSelect
                label={gt`Composer`}
                value={effects.frame}
                onChange={(frame) => update({ frame })}
                options={AgentEffectFrame.literals.map((frame) => ({
                  value: frame,
                  label: m(FRAME_LABELS[frame]),
                  preview: <EffectSample frame={frame} />,
                }))}
              />
            }
          />
          <SettingsRow
            {...search("agent-effects-glyph")}
            title={
              <RowTitle
                title={search("agent-effects-glyph").title}
                tip={gt`A small animated mark beside the working and thinking labels.`}
              />
            }
            control={
              <EffectSelect
                label={gt`Working indicator`}
                value={effects.glyph}
                onChange={(glyph) => update({ glyph })}
                options={AgentEffectGlyph.literals.map((glyph) => ({
                  value: glyph,
                  label: m(GLYPH_LABELS[glyph]),
                  preview:
                    glyph === "none" ? (
                      <BanIcon aria-hidden className="size-4 text-muted-foreground" />
                    ) : (
                      <span className="text-lg">
                        <AgentGlyph glyph={glyph} />
                      </span>
                    ),
                }))}
              />
            }
          />
          <SettingsRow
            {...search("agent-effects-words")}
            title={
              <RowTitle
                title={search("agent-effects-words").title}
                tip={gt`Words that rotate beside the indicator while the agent thinks or works. The running tool and the timer always stay as they are.`}
              />
            }
            control={
              <EffectSelect
                label={gt`Status words`}
                value={effects.verbs}
                onChange={(verbs) => update({ verbs })}
                options={AgentEffectVerbs.literals.map((verbs) => ({
                  value: verbs,
                  label: m(VERB_LABELS[verbs]),
                  preview:
                    verbs === "custom" ? (
                      <PencilIcon aria-hidden className="size-4 text-muted-foreground" />
                    ) : (
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        {effects.glyph === "none" ? null : <AgentGlyph glyph={effects.glyph} />}
                        {verbs === "off" ? (
                          gt`Working`
                        ) : (
                          <AgentStatusWord
                            words={statusWordsFor({ ...effects, verbs }, "working")}
                            seed={`option:${verbs}`}
                            startedAtMs={null}
                            textEffect="none"
                          />
                        )}
                      </span>
                    ),
                }))}
              />
            }
          >
            {effects.verbs === "custom" ? (
              <div className="pt-2 pb-1">
                <DraftInput
                  aria-label={gt`Your words, separated by commas`}
                  placeholder={gt`Weaving, Untangling, Brewing`}
                  maxLength={AGENT_EFFECT_CUSTOM_VERBS_MAX_LENGTH}
                  value={effects.customVerbs}
                  onCommit={(customVerbs) => update({ customVerbs })}
                />
              </div>
            ) : null}
          </SettingsRow>
          <SettingsRow
            {...search("agent-effects-text")}
            title={
              <RowTitle
                title={search("agent-effects-text").title}
                tip={gt`How the status word moves, including the original Thinking and Working. Same as labels uses the label style below.`}
              />
            }
            control={
              <EffectSelect
                label={gt`Word effect`}
                value={effects.textEffect}
                onChange={(textEffect) => update({ textEffect })}
                options={AgentEffectTextEffect.literals.map((textEffect) => ({
                  value: textEffect,
                  label: m(TEXT_EFFECT_LABELS[textEffect]),
                  preview:
                    textEffect === "none" ? (
                      <BanIcon aria-hidden className="size-4 text-muted-foreground" />
                    ) : (
                      <span
                        className={cn(
                          "text-muted-foreground",
                          textEffect === "style" && "agent-live-label",
                        )}
                      >
                        <AgentStatusWord
                          words={["Weaving"]}
                          seed="option"
                          startedAtMs={null}
                          textEffect={textEffect}
                        />
                      </span>
                    ),
                }))}
              />
            }
          />
          <SettingsRow
            {...search("agent-effects-thinking")}
            title={
              <RowTitle
                title={search("agent-effects-thinking").title}
                tip={gt`How labels that show the agent is busy move, and the timer beside a word with its own effect.`}
              />
            }
            control={
              <EffectSelect
                label={gt`Thinking and working`}
                value={effects.thinking}
                onChange={(thinking) => update({ thinking })}
                options={AgentEffectThinkingStyle.literals.map((thinking) => ({
                  value: thinking,
                  label: m(THINKING_LABELS[thinking]),
                  preview:
                    thinking === "off" ? (
                      <BanIcon aria-hidden className="size-4 text-muted-foreground" />
                    ) : (
                      <span
                        className="agent-live-label text-muted-foreground"
                        data-thinking={thinking}
                      >
                        {gt`Thinking`}
                      </span>
                    ),
                }))}
              />
            }
          />
          <SettingsRow
            {...search("agent-effects-subagent")}
            title={
              <RowTitle
                title={search("agent-effects-subagent").title}
                tip={gt`How a running subagent's avatar and status spinner move, in threads and the Agent Hub.`}
              />
            }
            control={
              <EffectSelect
                label={gt`Running subagents`}
                value={effects.subagent}
                onChange={(subagent) => update({ subagent })}
                options={AgentEffectSubagentStyle.literals.map((subagent) => ({
                  value: subagent,
                  label: m(SUBAGENT_LABELS[subagent]),
                  preview: (
                    <span
                      data-subagent={subagent}
                      className="agent-live-orb relative inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted"
                    >
                      <BotIcon aria-hidden className="size-3 text-muted-foreground" />
                    </span>
                  ),
                }))}
              />
            }
          />
          <SettingsRow
            {...search("agent-effects-reveal")}
            title={
              <RowTitle
                title={search("agent-effects-reveal").title}
                tip={gt`How new text arrives while a reply streams. Caret and droplet mark where it is being written.`}
              />
            }
            control={
              <EffectSelect
                label={gt`Streaming text`}
                value={effects.reveal}
                onChange={(reveal) => update({ reveal })}
                options={AgentEffectReveal.literals.map((reveal) => ({
                  value: reveal,
                  label: m(REVEAL_LABELS[reveal]),
                  preview: (
                    <span
                      aria-hidden
                      data-reveal={reveal}
                      className="agent-reveal-sample h-4 text-sm text-muted-foreground"
                    >
                      {[0, 1, 2].map((index) => (
                        <i key={index} style={{ "--i": index } as CSSProperties} />
                      ))}
                    </span>
                  ),
                }))}
              />
            }
          />
          <div className="px-3 py-1 sm:px-4">
            <Button
              type="button"
              variant="ghost-muted"
              size="compact"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen(!advancedOpen)}
            >
              <ChevronDownIcon
                aria-hidden
                className={cn("size-3.5 transition-transform", !advancedOpen && "-rotate-90")}
              />
              {gt`Advanced`}
            </Button>
          </div>
          {advancedOpen ? (
            <>
              <SettingsRow
                {...search("agent-effects-glow")}
                title={
                  <RowTitle
                    title={search("agent-effects-glow").title}
                    tip={gt`How far and how strongly the light spreads around the composer.`}
                  />
                }
                control={
                  <EffectSlider
                    id="agent-effects-glow-slider"
                    label={gt`Glow`}
                    value={effects.glow}
                    max={100}
                    step={5}
                    unit="%"
                    sample={<EffectSample glow={effects.glow / 100} />}
                    onChange={(glow) => update({ glow })}
                  />
                }
              />
              <SettingsRow
                {...search("agent-effects-edge")}
                title={
                  <RowTitle
                    title={search("agent-effects-edge").title}
                    tip={gt`Width of the line around the composer. 0 leaves only the light.`}
                  />
                }
                control={
                  <EffectSlider
                    id="agent-effects-edge-slider"
                    label={gt`Edge width`}
                    value={effects.edgeWidth}
                    max={MAX_AGENT_EFFECT_EDGE_WIDTH}
                    step={1}
                    unit="px"
                    sample={<EffectSample glow={0} edge={effects.edgeWidth} />}
                    onChange={(edgeWidth) => update({ edgeWidth })}
                  />
                }
              />
              <SettingsRow
                {...search("agent-effects-speed")}
                title={
                  <RowTitle
                    title={search("agent-effects-speed").title}
                    tip={gt`How fast the effects move.`}
                  />
                }
                control={
                  <EffectSelect
                    label={gt`Effect speed`}
                    value={effects.speed}
                    onChange={(speed) => update({ speed })}
                    options={AgentEffectSpeed.literals.map((speed) => ({
                      value: speed,
                      label: m(SPEED_LABELS[speed]),
                      preview: (
                        <span
                          className="text-base"
                          style={
                            {
                              "--agent-live-speed": AGENT_EFFECT_SPEED_SCALE[speed],
                            } as CSSProperties
                          }
                        >
                          <AgentGlyph glyph={effects.glyph === "none" ? "orbit" : effects.glyph} />
                        </span>
                      ),
                    }))}
                  />
                }
              />
              <SettingsRow
                {...search("agent-effects-follow-activity")}
                title={
                  <RowTitle
                    title={search("agent-effects-follow-activity").title}
                    tip={gt`Speed the effects up while the agent streams text or calls tools, and calm them while it waits.`}
                  />
                }
                control={
                  <Switch
                    checked={effects.followActivity}
                    onCheckedChange={(checked) => update({ followActivity: Boolean(checked) })}
                    aria-label={gt`Follow the agent's pace`}
                  />
                }
              />
            </>
          ) : null}
        </>
      ) : null}
    </SettingsSection>
  );
}
