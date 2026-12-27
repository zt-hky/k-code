import type { CSSProperties, ReactNode } from "react";

export function SettingSlider(props: {
  id: string;
  label: string;
  value: number;
  min?: number;
  max: number;
  step: number;
  unit: string;
  sample?: ReactNode;
  onChange: (value: number) => void;
}) {
  const { min = 0, max } = props;
  const ratio = (props.value - min) / (max - min);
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
        max={max}
        min={min}
        onChange={(event) => props.onChange(event.currentTarget.valueAsNumber)}
        step={props.step}
        style={style}
        type="range"
        value={props.value}
      />
    </div>
  );
}

export function ColorPick(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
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
