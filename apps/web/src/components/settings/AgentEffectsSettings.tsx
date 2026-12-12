import type { CSSProperties } from "react";
import { msg, useGT, useMessages } from "gt-react";
import {
  AgentEffectMotion,
  AgentEffectPalette,
  AgentEffectSpeed,
  AgentEffectThinkingStyle,
  DEFAULT_UNIFIED_SETTINGS,
  MAX_AGENT_EFFECT_EDGE_WIDTH,
  type AgentEffectsSettings,
} from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";

import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const PALETTE_LABELS: Record<AgentEffectPalette, string> = {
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
};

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
  flow: msg("Flowing colors"),
  sweep: msg("Sweep, like Oh My Pi"),
  scanner: msg("Scanner"),
  shimmer: msg("Shimmer"),
  off: msg("Off"),
};

const MOTION_LABELS: Record<AgentEffectMotion, string> = {
  ltr: msg("Left to right"),
  rtl: msg("Right to left"),
  diagonal: msg("Diagonal"),
  spin: msg("Spin"),
  center: msg("From the center"),
  breathe: msg("Breathe"),
  off: msg("Off"),
};

const isPalette = Schema.is(AgentEffectPalette);
const isSpeed = Schema.is(AgentEffectSpeed);
const isThinkingStyle = Schema.is(AgentEffectThinkingStyle);
const isMotion = Schema.is(AgentEffectMotion);

function MotionSelect(props: {
  label: string;
  value: AgentEffectMotion;
  onChange: (motion: AgentEffectMotion) => void;
}) {
  const m = useMessages();
  return (
    <div className="w-full sm:w-44">
      <Select
        value={props.value}
        onValueChange={(value) => {
          if (isMotion(value)) props.onChange(value);
        }}
      >
        <SelectTrigger size="sm" className="w-full min-w-0" aria-label={props.label}>
          <SelectValue>{m(MOTION_LABELS[props.value])}</SelectValue>
        </SelectTrigger>
        <SelectPopup align="end" alignItemWithTrigger={false}>
          {AgentEffectMotion.literals.map((motion) => (
            <SelectItem key={motion} value={motion}>
              {m(MOTION_LABELS[motion])}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
}

function PaletteSwatch({ palette }: { palette: AgentEffectPalette }) {
  return <span aria-hidden data-agent-palette={palette} className="agent-live-swatch" />;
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

export function AgentEffectsSection() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const effects = settings.agentEffects;
  const defaults = DEFAULT_UNIFIED_SETTINGS.agentEffects;
  const update = (patch: Partial<AgentEffectsSettings>) =>
    updateSettings({ agentEffects: { ...effects, ...patch } });
  const isDefault = (Object.keys(defaults) as Array<keyof AgentEffectsSettings>).every(
    (key) => effects[key] === defaults[key],
  );

  return (
    <SettingsSection id="agent-effects-section" title={gt`Agent effects`}>
      <SettingsRow
        {...searchableSetting("agent-effects")}
        description={gt`Light up the composer, and the thinking and working labels, while the agent works.`}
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
      {effects.enabled ? (
        <>
          <SettingsRow
            {...searchableSetting("agent-effects-palette")}
            description={gt`The colors the effects flow through.`}
            control={
              <div className="w-full sm:w-44">
                <Select
                  value={effects.palette}
                  onValueChange={(value) => {
                    if (isPalette(value)) update({ palette: value });
                  }}
                >
                  <SelectTrigger
                    size="sm"
                    className="w-full min-w-0"
                    aria-label={gt`Effect colors`}
                  >
                    <SelectValue>
                      <span className="flex items-center gap-2">
                        <PaletteSwatch palette={effects.palette} />
                        {m(PALETTE_LABELS[effects.palette])}
                      </span>
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup align="end" alignItemWithTrigger={false}>
                    {AgentEffectPalette.literals.map((palette) => (
                      <SelectItem key={palette} value={palette}>
                        <span className="flex items-center gap-2">
                          <PaletteSwatch palette={palette} />
                          {m(PALETTE_LABELS[palette])}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            }
          />
          <SettingsRow
            {...searchableSetting("agent-effects-glow")}
            description={gt`How strongly the colors glow around the composer.`}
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
            {...searchableSetting("agent-effects-inside")}
            description={gt`How much of the color shows through the composer's glass. Lower keeps the text area calm.`}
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
            {...searchableSetting("agent-effects-edge")}
            description={gt`Width of the flowing edge around the composer. 0 hides it.`}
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
            {...searchableSetting("agent-effects-speed")}
            description={gt`How fast the colors move.`}
            control={
              <div className="w-full sm:w-40">
                <Select
                  value={effects.speed}
                  onValueChange={(value) => {
                    if (isSpeed(value)) update({ speed: value });
                  }}
                >
                  <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Effect speed`}>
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
            {...searchableSetting("agent-effects-follow-activity")}
            description={gt`Speed the colors up while the agent streams text or calls tools, and calm them while it waits.`}
            control={
              <Switch
                checked={effects.followActivity}
                onCheckedChange={(checked) => update({ followActivity: Boolean(checked) })}
                aria-label={gt`Follow the agent's pace`}
              />
            }
          />
          <SettingsRow
            {...searchableSetting("agent-effects-thinking")}
            description={gt`How the Thinking and Working labels, and their icons, show that the agent is busy.`}
            control={
              <div className="w-full sm:w-52">
                <Select
                  value={effects.thinking}
                  onValueChange={(value) => {
                    if (isThinkingStyle(value)) update({ thinking: value });
                  }}
                >
                  <SelectTrigger
                    size="sm"
                    className="w-full min-w-0"
                    aria-label={gt`Thinking and working`}
                  >
                    <SelectValue>{m(THINKING_LABELS[effects.thinking])}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup align="end" alignItemWithTrigger={false}>
                    {AgentEffectThinkingStyle.literals.map((style) => (
                      <SelectItem key={style} value={style}>
                        {m(THINKING_LABELS[style])}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            }
          />
          <SettingsRow
            {...searchableSetting("agent-effects-composer-motion")}
            description={gt`How the colors move in the composer's glow.`}
            control={
              <MotionSelect
                label={gt`Composer motion`}
                value={effects.composerMotion}
                onChange={(composerMotion) => update({ composerMotion })}
              />
            }
          />
          <SettingsRow
            {...searchableSetting("agent-effects-subagent-motion")}
            description={gt`How a faint wash of the colors moves behind each running subagent.`}
            control={
              <MotionSelect
                label={gt`Subagent motion`}
                value={effects.subagentMotion}
                onChange={(subagentMotion) => update({ subagentMotion })}
              />
            }
          />
          <SettingsRow
            {...searchableSetting("agent-effects-hub-motion")}
            description={gt`How a faint wash of the colors moves behind each running agent in the agent hub.`}
            control={
              <MotionSelect
                label={gt`Agent hub motion`}
                value={effects.hubMotion}
                onChange={(hubMotion) => update({ hubMotion })}
              />
            }
          />
        </>
      ) : null}
    </SettingsSection>
  );
}
