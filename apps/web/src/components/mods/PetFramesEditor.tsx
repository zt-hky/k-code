import type { PetArea } from "@t3tools/shared/mods";
import { useGT } from "gt-react";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, useRef, useState } from "react";

import { type Grip, MOST_FRAMES, reshape } from "./petFrames";
import type { PetLook } from "./petLook";

const GRIPS = ["n", "e", "s", "w", "ne", "se", "sw", "nw"] as const;
const STEP = 16;
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-STEP, 0],
  ArrowRight: [STEP, 0],
  ArrowUp: [0, -STEP],
  ArrowDown: [0, STEP],
};
/** A click on an empty place draws nothing. */
const SLIP = 12;

const gripStyle = (grip: (typeof GRIPS)[number]): CSSProperties => ({
  position: "absolute",
  cursor: `${grip}-resize`,
  ...(grip.length === 2
    ? { width: 18, height: 18 }
    : grip === "n" || grip === "s"
      ? { left: 12, right: 12, height: 12 }
      : { top: 12, bottom: 12, width: 12 }),
  ...(grip.includes("n") ? { top: -7 } : {}),
  ...(grip.includes("s") ? { bottom: -7 } : {}),
  ...(grip.includes("w") ? { left: -7 } : {}),
  ...(grip.includes("e") ? { right: -7 } : {}),
});

const BUTTON: CSSProperties = {
  border: 0,
  borderRadius: 8,
  padding: "6px 12px",
  font: "inherit",
  cursor: "pointer",
  color: "inherit",
  background: "rgb(255 255 255 / 0.14)",
};

/**
 * Lets the user draw the frames the pet stays in, over the whole screen or the app. Its look is
 * inline because a window of its own has none of the app's styles.
 */
export function PetFramesEditor({
  frames,
  box,
  least,
  look,
  onChange,
  onDone,
}: {
  readonly frames: ReadonlyArray<PetArea>;
  readonly box: { readonly width: number; readonly height: number };
  /** The pet has to fit in. */
  readonly least: { readonly width: number; readonly height: number };
  readonly look: PetLook;
  readonly onChange: (frames: ReadonlyArray<PetArea>) => void;
  readonly onDone: () => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState<{ readonly index: number; readonly frame: PetArea } | null>(
    null,
  );
  const grabbed = useRef<{
    readonly index: number;
    readonly grip: Grip;
    readonly from: PetArea;
    readonly x: number;
    readonly y: number;
  } | null>(null);
  const isFull = frames.length >= MOST_FRAMES;
  const shown = frames.map((frame, index) => (draft?.index === index ? draft.frame : frame));
  if (draft && draft.index === frames.length) shown.push(draft.frame);

  const put = (index: number, frame: PetArea) =>
    onChange(
      index === frames.length
        ? [...frames, frame]
        : frames.map((other, at) => (at === index ? frame : other)),
    );
  const remove = (index: number) => onChange(frames.filter((_, at) => at !== index));
  const add = () => {
    const width = Math.max(least.width * 3, box.width * 0.3);
    const height = Math.max(least.height * 1.6, box.height * 0.25);
    const shift = frames.length * 28;
    put(
      frames.length,
      reshape({ x: 0, y: 0, width, height }, "move", 60 + shift, 90 + shift, least, box),
    );
  };

  const grab = (event: PointerEvent<HTMLElement>, index: number, grip: Grip, from: PetArea) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    grabbed.current = { index, grip, from, x: event.clientX, y: event.clientY };
  };
  const drag = (event: PointerEvent) => {
    const from = grabbed.current;
    if (from === null) return;
    event.stopPropagation();
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (from.index === frames.length) {
      if (Math.hypot(dx, dy) < SLIP) return;
      const grip = `${dy < 0 ? "n" : "s"}${dx < 0 ? "w" : "e"}` as const;
      const corner = {
        x: Math.max(0, Math.min(from.x - (dx < 0 ? least.width : 0), box.width - least.width)),
        y: Math.max(0, Math.min(from.y - (dy < 0 ? least.height : 0), box.height - least.height)),
        ...least,
      };
      const more = [
        Math.sign(dx) * Math.max(0, Math.abs(dx) - least.width),
        Math.sign(dy) * Math.max(0, Math.abs(dy) - least.height),
      ] as const;
      return setDraft({ index: from.index, frame: reshape(corner, grip, ...more, least, box) });
    }
    setDraft({ index: from.index, frame: reshape(from.from, from.grip, dx, dy, least, box) });
  };
  const drop = (event: PointerEvent<HTMLElement>) => {
    if (grabbed.current === null) return;
    event.stopPropagation();
    grabbed.current = null;
    if (draft) put(draft.index, draft.frame);
    // The keys go on with the frame just drawn.
    if (draft?.index === frames.length) {
      const drawn = `:scope > :nth-child(${draft.index + 1})`;
      event.currentTarget.querySelector<HTMLElement>(drawn)?.focus();
    }
    setDraft(null);
  };
  const track = { onPointerMove: drag, onPointerUp: drop, onLostPointerCapture: drop };

  const pressOn = (event: KeyboardEvent, index: number, frame: PetArea) => {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      return remove(index);
    }
    const way = ARROWS[event.key];
    if (!way) return;
    event.preventDefault();
    put(index, reshape(frame, event.shiftKey ? "se" : "move", ...way, least, box));
  };

  return (
    <div
      role="dialog"
      tabIndex={-1}
      aria-label={gt`Frames for the pet`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onDone();
      }}
      onPointerDown={(event) => {
        if (!isFull) grab(event, frames.length, "se", { x: 0, y: 0, width: 0, height: 0 });
      }}
      {...track}
      style={{
        position: "fixed",
        inset: 0,
        overflow: "hidden",
        cursor: isFull ? "default" : "crosshair",
        touchAction: "none",
        userSelect: "none",
        outline: "none",
        background: "rgb(10 14 24 / 0.42)",
        color: "#fff",
        font: "500 13px/1.4 Inter, system-ui, sans-serif",
      }}
    >
      {shown.map((frame, index) => (
        <div
          // oxlint-disable-next-line react/no-array-index-key -- a frame is known only by its number, and none change places
          key={index}
          role="group"
          tabIndex={0}
          aria-label={gt`Frame ${index + 1}`}
          onPointerDown={(event) => grab(event, index, "move", frame)}
          {...track}
          onKeyDown={(event) => pressOn(event, index, frame)}
          style={{
            position: "absolute",
            left: frame.x,
            top: frame.y,
            width: frame.width,
            height: frame.height,
            boxSizing: "border-box",
            border: `2.5px dashed ${look.main}`,
            borderRadius: look.pixel ? 0 : 16,
            background: `color-mix(in srgb, ${look.main} 20%, transparent)`,
            cursor: "move",
          }}
        >
          <span
            style={{
              position: "absolute",
              left: 10,
              top: 8,
              padding: "1px 9px",
              borderRadius: 99,
              background: look.main,
              color: look.ink,
              fontWeight: 700,
            }}
          >
            {index + 1}
          </span>
          {GRIPS.map((grip) => (
            <span
              key={grip}
              onPointerDown={(event) => grab(event, index, grip, frame)}
              {...track}
              style={{
                ...gripStyle(grip),
                ...(grip.length === 2
                  ? {
                      boxSizing: "border-box",
                      borderRadius: look.pixel ? 0 : 99,
                      border: `2.5px solid ${look.ink}`,
                      background: "#fff",
                    }
                  : {}),
              }}
            />
          ))}
          <button
            type="button"
            aria-label={gt`Remove frame ${index + 1}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => remove(index)}
            style={{
              ...BUTTON,
              position: "absolute",
              right: 10,
              top: 8,
              width: 26,
              height: 26,
              padding: 0,
              borderRadius: 99,
              background: "#fff",
              color: "#b3261e",
              fontSize: 16,
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
      ))}
      <div
        onPointerDown={(event) => event.stopPropagation()}
        style={{
          position: "absolute",
          top: 16,
          left: 0,
          right: 0,
          width: "fit-content",
          marginInline: "auto",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          maxWidth: "calc(100% - 32px)",
          boxSizing: "border-box",
          padding: "8px 8px 8px 16px",
          borderRadius: 14,
          cursor: "default",
          background: "rgb(22 27 40 / 0.95)",
          boxShadow: "0 8px 30px rgb(0 0 0 / 0.35)",
        }}
      >
        <span style={{ marginRight: 8 }}>
          {gt`Drag on an empty place to draw a frame. The pet stays inside and warps from one to another.`}
        </span>
        <button type="button" disabled={isFull} onClick={add} style={BUTTON}>
          {gt`Add frame`}
        </button>
        <button
          type="button"
          disabled={frames.length === 0}
          onClick={() => onChange([])}
          style={{ ...BUTTON, opacity: frames.length === 0 ? 0.5 : 1 }}
        >
          {gt`Remove all`}
        </button>
        <button
          type="button"
          autoFocus
          onClick={onDone}
          style={{ ...BUTTON, background: look.main, color: look.ink, fontWeight: 700 }}
        >
          {gt`Done`}
        </button>
      </div>
    </div>
  );
}
