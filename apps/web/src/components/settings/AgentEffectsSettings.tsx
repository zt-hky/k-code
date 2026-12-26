import { useState, type CSSProperties, type ReactNode } from "react";
import { msg, useGT, useMessages } from "gt-react";
import {
  ArrowUpIcon,
  AsteriskIcon,
  BanIcon,
  BotIcon,
  BrainIcon,
  ChevronDownIcon,
  MinusIcon,
  PartyPopperIcon,
  PowerOffIcon,
  SquareTerminalIcon,
  TerminalIcon,
  type LucideIcon,
} from "lucide-react";
import {
  AGENT_EFFECT_PRESET_IDS,
  applyAgentEffectPreset,
  matchingAgentEffectPreset,
  statusWordsFor,
  type AgentEffectPresetId,
  type AgentStatusPhase,
} from "@t3tools/client-runtime/agent-effects";
import {
  AgentEffectGlyph,
  AgentEffectIntensity,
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
import * as Schema from "effect/Schema";

import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { AgentGlyph, AgentStatusWord } from "../chat/AgentStatus";
import { ComposerSurface, composerMainSurfaceClassName } from "../chat/ComposerSurface";
import { OmpInfo } from "../omp/ompUi";
import { Button } from "../ui/button";
import { DraftInput } from "../ui/draft-input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const PALETTE_LABELS: Record<AgentEffectPalette, string> = {
  kcode: msg("K-code"),
  aurora: msg("Aurora"),
  ocean: msg("Ocean"),
  sunset: msg("Sunset"),
  forest: msg("Forest"),
  rainbow: msg("Rainbow"),
  neon: msg("Neon"),
  candy: msg("Candy"),
  ember: msg("Ember"),
  glacier: msg("Glacier"),
  orchid: msg("Orchid"),
  citrus: msg("Citrus"),
  mint: msg("Mint"),
  rose: msg("Rose"),
  mono: msg("Mono"),
  provider: msg("Provider accent"),
  custom: msg("Your colors"),
};

const PALETTE_ORDER: ReadonlyArray<AgentEffectPalette> = [
  "kcode",
  "aurora",
  "ocean",
  "sunset",
  "forest",
  "rainbow",
  "neon",
  "candy",
  "ember",
  "glacier",
  "orchid",
  "citrus",
  "mint",
  "rose",
  "mono",
  "provider",
  "custom",
];

const SPEED_LABELS: Record<AgentEffectSpeed, string> = {
  slowest: msg("Slowest"),
  slower: msg("Slower"),
  slow: msg("Slow"),
  normal: msg("Normal"),
  fast: msg("Fast"),
  faster: msg("Faster"),
  fastest: msg("Fastest"),
};

const THINKING_LABELS: Record<AgentEffectThinkingStyle, string> = {
  flow: msg("Flow"),
  sweep: msg("Sweep"),
  scanner: msg("Scanner"),
  shimmer: msg("Shimmer"),
  pulse: msg("Pulse"),
  breathe: msg("Breathe"),
  aurora: msg("Aurora"),
  tide: msg("Tide"),
  ember: msg("Ember"),
  ripple: msg("Ripple"),
  constellation: msg("Stars"),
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
  prism: msg("Prism"),
  bars: msg("Wave bars"),
  braille: msg("Braille"),
  pixel: msg("Pixel"),
  constellation: msg("Constellation"),
  ink: msg("Ink drop"),
  spark: msg("Spark"),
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
  style: msg("Follow thinking style"),
  shimmer: msg("Shimmer"),
  wave: msg("Gradient wave"),
  lift: msg("Letter lift"),
  typewriter: msg("Typewriter"),
  glow: msg("Glow"),
  none: msg("None"),
};

const REVEAL_LABELS: Record<AgentEffectReveal, string> = {
  droplet: msg("Droplet"),
  caret: msg("Caret"),
  fade: msg("Fade"),
  none: msg("None"),
};

const INTENSITY_LABELS: Record<AgentEffectIntensity, string> = {
  subtle: msg("Subtle"),
  normal: msg("Normal"),
  vivid: msg("Vivid"),
};

const PRESETS: Record<AgentEffectPresetId, { icon: LucideIcon; label: string }> = {
  kcode: { icon: BotIcon, label: msg("K-code") },
  claude: { icon: AsteriskIcon, label: msg("Claude-like") },
  minimal: { icon: MinusIcon, label: msg("Minimal") },
  playful: { icon: PartyPopperIcon, label: msg("Playful") },
  terminal: { icon: SquareTerminalIcon, label: msg("Terminal") },
  off: { icon: PowerOffIcon, label: msg("Off") },
};

const isSpeed = Schema.is(AgentEffectSpeed);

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

interface TileOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly preview: ReactNode;
}

/** Icon tiles, each named by a tooltip and its accessible label; arrow keys move between them. */
function Tiles<T extends string>(props: {
  label: string;
  value: T | null;
  options: ReadonlyArray<TileOption<T>>;
  onChange: (value: T) => void;
  showLabel?: boolean;
}) {
  const { options, onChange } = props;
  return (
    <div ref={observeVisibleAnimation} className="w-full pt-2 pb-1">
      <ToggleGroup
        aria-label={props.label}
        variant="default"
        className="w-full flex-wrap"
        value={props.value === null ? [] : [props.value]}
        onValueChange={(next) => {
          const picked = options.find((option) => option.value === next[0]);
          if (picked) onChange(picked.value);
        }}
      >
        {options.map((option) => (
          <SharedTooltipTrigger
            key={option.value}
            label={option.label}
            render={
              <Toggle value={option.value} variant="tile" size="tile" aria-label={option.label} />
            }
          >
            {option.preview}
            {props.showLabel ? (
              <span className="text-2xs leading-none text-muted-foreground">{option.label}</span>
            ) : null}
          </SharedTooltipTrigger>
        ))}
      </ToggleGroup>
    </div>
  );
}

/** A short list of words as one segmented control. */
function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: ReadonlyArray<{ readonly value: T; readonly label: string }>;
  onChange: (value: T) => void;
}) {
  const { options, onChange } = props;
  return (
    <ToggleGroup
      aria-label={props.label}
      className="max-w-full flex-wrap"
      value={[props.value]}
      onValueChange={(next) => {
        const picked = options.find((option) => option.value === next[0]);
        if (picked) onChange(picked.value);
      }}
    >
      {options.map((option) => (
        <Toggle key={option.value} value={option.value}>
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

function EffectSlider(props: {
  id: string;
  label: string;
  value: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  const ratio = props.value / props.max;
  const style = {
    "--settings-slider-progress": `${ratio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - ratio}rem`,
  } as CSSProperties;
  return (
    <div className="flex w-full items-center gap-3 sm:w-52">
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
  const words = statusWordsFor(effects, props.phase);
  const paint = words.length === 0 || effects.textEffect === "style";
  return (
    <div className="flex items-center gap-2 text-muted-foreground">
      <span className="flex size-4 shrink-0 items-center justify-center">
        {effects.glyph !== "none" ? (
          <AgentGlyph glyph={effects.glyph} />
        ) : props.phase === "thinking" ? (
          <BrainIcon className="agent-live-icon size-4" />
        ) : null}
      </span>
      <span className={cn("tabular-nums", paint && "agent-live-label")}>
        {words.length > 0 ? (
          <AgentStatusWord
            words={words}
            seed={`preview:${props.phase}`}
            startedAtMs={null}
            textEffect={effects.textEffect}
          />
        ) : props.phase === "thinking" ? (
          gt`Thinking`
        ) : (
          gt`Working`
        )}
        {props.suffix ? ` ${props.suffix}` : null}
      </span>
    </div>
  );
}

/** The live surfaces at their running state, so each setting shows its effect as it changes. */
function AgentEffectsPreview({ effects }: { effects: AgentEffectsSettings }) {
  const gt = useGT();
  return (
    <div
      ref={observeVisibleAnimation}
      aria-hidden
      className="mt-3 mb-3 flex flex-col gap-3 rounded-xl border bg-background px-8 pt-5 pb-8 text-sm"
    >
      <PreviewStatusRow phase="thinking" effects={effects} />
      <PreviewStatusRow phase="working" effects={effects} suffix={gt`for 42s`} />
      <div className="flex items-center gap-2">
        <span className="agent-live-orb relative inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted ring-2 ring-background">
          <BotIcon className="size-3.5 text-muted-foreground" />
        </span>
        <span className="font-medium">{gt`reviewer`}</span>
        <TerminalIcon className="agent-live-icon size-3.5 shrink-0" />
        <span className="agent-live-label min-w-0 flex-1 truncate">{gt`Running the tests`}</span>
        <span className="agent-live-spinner size-3.5 shrink-0" />
      </div>
      <div className="chat-markdown text-sm [&>p]:m-0" data-streaming>
        <p>{gt`Wiring the handler into the router`}</p>
      </div>
      <ComposerSurface.Shell className="mt-3">
        <div className="relative">
          <div className={composerMainSurfaceClassName()}>
            <div className="flex h-20 flex-col justify-between rounded-2xl px-4 py-3">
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
      >
        {effects.enabled ? <AgentEffectsPreview effects={effects} /> : null}
      </SettingsRow>
      <SettingsRow {...search("agent-effects-presets")}>
        <Tiles
          label={gt`Presets`}
          showLabel
          value={activePreset}
          onChange={(id) => updateSettings({ agentEffects: applyAgentEffectPreset(effects, id) })}
          options={AGENT_EFFECT_PRESET_IDS.map((id) => {
            const { icon: Icon, label } = PRESETS[id];
            return { value: id, label: m(label), preview: <Icon aria-hidden className="size-4" /> };
          })}
        />
      </SettingsRow>
      {effects.enabled ? (
        <>
          <SettingsRow
            {...search("agent-effects-palette")}
            title={
              <RowTitle
                title={search("agent-effects-palette").title}
                tip={gt`The colors the effects flow through. Provider accent follows the provider running the thread.`}
              />
            }
            control={
              effects.palette === "custom" ? (
                <div className="flex items-center gap-1">
                  <ColorPick
                    label={gt`First color`}
                    value={effects.customColors[0]}
                    onChange={(color) => update({ customColors: [color, effects.customColors[1]] })}
                  />
                  <ColorPick
                    label={gt`Second color`}
                    value={effects.customColors[1]}
                    onChange={(color) => update({ customColors: [effects.customColors[0], color] })}
                  />
                </div>
              ) : undefined
            }
          >
            <Tiles
              label={gt`Effect colors`}
              value={effects.palette}
              onChange={(palette) => update({ palette })}
              options={PALETTE_ORDER.map((palette) => ({
                value: palette,
                label: m(PALETTE_LABELS[palette]),
                preview: <PaletteSwatch palette={palette} />,
              }))}
            />
          </SettingsRow>
          <SettingsRow
            {...search("agent-effects-glyph")}
            title={
              <RowTitle
                title={search("agent-effects-glyph").title}
                tip={gt`A small animated mark beside the working and thinking labels.`}
              />
            }
          >
            <Tiles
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
                    <span className="text-base">
                      <AgentGlyph glyph={glyph} />
                    </span>
                  ),
              }))}
            />
          </SettingsRow>
          <SettingsRow
            {...search("agent-effects-words")}
            title={
              <RowTitle
                title={search("agent-effects-words").title}
                tip={gt`Words that rotate beside the glyph while the agent thinks or works. The running tool and the timer always stay as they are.`}
              />
            }
            control={
              <Segmented
                label={gt`Status words`}
                value={effects.verbs}
                onChange={(verbs) => update({ verbs })}
                options={AgentEffectVerbs.literals.map((verbs) => ({
                  value: verbs,
                  label: m(VERB_LABELS[verbs]),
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
            ) : effects.verbs === "off" ? null : (
              <p className="pt-1.5 text-xs text-muted-foreground">
                {statusWordsFor(effects, "working").slice(0, 4).join(", ")}
              </p>
            )}
          </SettingsRow>
          <SettingsRow
            {...search("agent-effects-text")}
            title={
              <RowTitle
                title={search("agent-effects-text").title}
                tip={gt`How the status word is painted. Follow thinking style uses the style chosen below.`}
              />
            }
          >
            <Tiles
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
                        "px-1 text-xs text-muted-foreground",
                        textEffect === "style" && "agent-live-label",
                      )}
                    >
                      <AgentStatusWord
                        words={["Weaving"]}
                        seed="tile"
                        startedAtMs={null}
                        textEffect={textEffect}
                      />
                    </span>
                  ),
              }))}
            />
          </SettingsRow>
          <SettingsRow
            {...search("agent-effects-thinking")}
            title={
              <RowTitle
                title={search("agent-effects-thinking").title}
                tip={gt`How labels that show the agent is busy move. Watch the preview above.`}
              />
            }
          >
            <Tiles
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
                      className="agent-live-label px-1 text-xs text-muted-foreground"
                      data-thinking={thinking}
                    >
                      {m(THINKING_LABELS[thinking])}
                    </span>
                  ),
              }))}
            />
          </SettingsRow>
          <SettingsRow
            {...search("agent-effects-subagent")}
            title={
              <RowTitle
                title={search("agent-effects-subagent").title}
                tip={gt`How a running subagent's avatar and status spinner move, in threads and the Agent Hub.`}
              />
            }
            control={
              <Segmented
                label={gt`Running subagents`}
                value={effects.subagent}
                onChange={(subagent) => update({ subagent })}
                options={AgentEffectSubagentStyle.literals.map((subagent) => ({
                  value: subagent,
                  label: m(SUBAGENT_LABELS[subagent]),
                }))}
              />
            }
          />
          <SettingsRow
            {...search("agent-effects-reveal")}
            title={
              <RowTitle
                title={search("agent-effects-reveal").title}
                tip={gt`How new text arrives while a reply streams. Droplet and caret also settle the new text from the palette.`}
              />
            }
            control={
              <Segmented
                label={gt`Streaming text`}
                value={effects.reveal}
                onChange={(reveal) => update({ reveal })}
                options={AgentEffectReveal.literals.map((reveal) => ({
                  value: reveal,
                  label: m(REVEAL_LABELS[reveal]),
                }))}
              />
            }
          />
          <SettingsRow
            {...search("agent-effects-intensity")}
            title={
              <RowTitle
                title={search("agent-effects-intensity").title}
                tip={gt`Scales the glow and the glyph and word effects together.`}
              />
            }
            control={
              <Segmented
                label={gt`Intensity`}
                value={effects.intensity}
                onChange={(intensity) => update({ intensity })}
                options={AgentEffectIntensity.literals.map((intensity) => ({
                  value: intensity,
                  label: m(INTENSITY_LABELS[intensity]),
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
                    tip={gt`How strongly the colors glow around the composer.`}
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
                    onChange={(glow) => update({ glow })}
                  />
                }
              />
              <SettingsRow
                {...search("agent-effects-inside")}
                title={
                  <RowTitle
                    title={search("agent-effects-inside").title}
                    tip={gt`How much of the color shows through the composer's glass. Lower keeps the text area calm.`}
                  />
                }
                control={
                  <EffectSlider
                    id="agent-effects-inside-slider"
                    label={gt`Color inside the composer`}
                    value={effects.insideColor}
                    max={100}
                    step={5}
                    unit="%"
                    onChange={(insideColor) => update({ insideColor })}
                  />
                }
              />
              <SettingsRow
                {...search("agent-effects-edge")}
                title={
                  <RowTitle
                    title={search("agent-effects-edge").title}
                    tip={gt`Width of the flowing edge around the composer. 0 hides it.`}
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
                    onChange={(edgeWidth) => update({ edgeWidth })}
                  />
                }
              />
              <SettingsRow
                {...search("agent-effects-speed")}
                title={
                  <RowTitle
                    title={search("agent-effects-speed").title}
                    tip={gt`How fast the colors and glyphs move.`}
                  />
                }
                control={
                  <div className="w-full sm:w-40">
                    <Select
                      value={effects.speed}
                      onValueChange={(value) => {
                        if (isSpeed(value)) update({ speed: value });
                      }}
                    >
                      <SelectTrigger
                        size="sm"
                        className="w-full min-w-0"
                        aria-label={gt`Effect speed`}
                      >
                        <SelectValue>{m(SPEED_LABELS[effects.speed])}</SelectValue>
                      </SelectTrigger>
                      <SelectPopup align="end" alignItemWithTrigger={false}>
                        {AgentEffectSpeed.literals.map((speed) => (
                          <SelectItem key={speed} value={speed}>
                            {m(SPEED_LABELS[speed])}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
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
