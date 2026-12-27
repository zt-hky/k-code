import type { ReactNode } from "react";

// Only Chromium is known to pass CSS zoom on to the page in a frame, which then draws at its real
// size. A transform stretches a page that draws at 100%, so it looks soft.
const ZOOMS_FRAMES = "userAgentData" in navigator;

/** A mod's page at its own width and height, shown `scale` times as big. */
export function ScaledPage({
  width,
  height,
  scale,
  children,
}: {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly children: ReactNode;
}) {
  return (
    <div
      style={{
        width,
        height,
        ...(ZOOMS_FRAMES
          ? { zoom: scale }
          : { transform: `scale(${scale})`, transformOrigin: "0 0" }),
      }}
    >
      {children}
    </div>
  );
}
