import { OVERLAY_SIZE } from "@t3tools/shared/mods";
import { useGT } from "gt-react";
import { type PointerEvent, useRef } from "react";

const clampScale = (scale: number) =>
  Math.max(OVERLAY_SIZE.min, Math.min(OVERLAY_SIZE.max, Math.round(scale * 100))) / 100;

/**
 * The corner that makes an overlay bigger or smaller. Its look is inline because a pet's own window
 * has none of the app's styles; `className` only says when it shows.
 */
export function ResizeGrip({
  name,
  width,
  height,
  scale,
  className,
  onResize,
}: {
  readonly name: string;
  /** The page's size at 100%. */
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly className?: string;
  readonly onResize: (scale: number, done: boolean) => void;
}) {
  const gt = useGT();
  const grabbed = useRef<{
    readonly x: number;
    readonly y: number;
    readonly scale: number;
    readonly zoom: number;
    next: number;
  } | null>(null);
  // Only screen coordinates stay put while a pet's window grows or is pushed back on the screen.
  const pull = (event: PointerEvent) => {
    const from = grabbed.current;
    if (from === null) return;
    const dx = (event.screenX - from.x) / from.zoom / width;
    const dy = (event.screenY - from.y) / from.zoom / height;
    from.next = clampScale(from.scale + (dx + dy) / 2);
    onResize(from.next, false);
  };
  return (
    <button
      type="button"
      aria-label={gt`Resize ${name}`}
      className={className}
      style={{
        position: "absolute",
        right: 0,
        bottom: 0,
        width: 20,
        height: 20,
        padding: 3,
        border: "1px solid rgb(0 0 0 / 0.15)",
        borderRadius: 10,
        background: "#fff",
        color: "#334155",
        boxShadow: "0 1px 3px rgb(0 0 0 / 0.25)",
        cursor: "nwse-resize",
        touchAction: "none",
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const view = event.currentTarget.ownerDocument.defaultView ?? window;
        event.currentTarget.setPointerCapture(event.pointerId);
        grabbed.current = {
          x: event.screenX,
          y: event.screenY,
          scale,
          zoom: view.outerWidth / view.innerWidth || 1,
          next: scale,
        };
      }}
      onPointerMove={pull}
      onLostPointerCapture={() => {
        if (grabbed.current) onResize(grabbed.current.next, true);
        grabbed.current = null;
      }}
      onKeyDown={(event) => {
        const step = { ArrowUp: 0.1, ArrowRight: 0.1, ArrowDown: -0.1, ArrowLeft: -0.1 }[event.key];
        if (step === undefined) return;
        event.preventDefault();
        onResize(clampScale(scale + step), true);
      }}
    >
      <svg viewBox="0 0 12 12" aria-hidden style={{ display: "block", width: 12, height: 12 }}>
        <path
          d="M2 5V2h3M10 7v3H7M2 2l8 8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
