import type { PetTravel } from "@t3tools/contracts/mods";
import type { ModMotion } from "@t3tools/shared/mods";
import type { ReactNode } from "react";

import { runAgentEffectClock } from "~/lib/agentEffectClock";
import { lookStyle, type PetLook } from "./petLook";
import { WARP_MS } from "./petPath";
import { MOOD_STYLES, MOODS, type PetMood } from "./petSceneArt";
import { VEHICLE_STYLES, type VehicleName, VEHICLES } from "./petVehicleArt";

type WarpStyle = NonNullable<PetTravel["warp"]>;

const star = (x: number, y: number, size: number) =>
  `<path d="M${x} ${y - size}L${x + size * 0.28} ${y - size * 0.28} ${x + size} ${y} ${x + size * 0.28} ${y + size * 0.28} ${x} ${y + size} ${x - size * 0.28} ${y + size * 0.28} ${x - size} ${y} ${x - size * 0.28} ${y - size * 0.28}Z"/>`;

/** Around a pet that vanishes or appears, in a box of 100. */
const EFFECTS: Record<WarpStyle, string> = {
  puff: Array.from({ length: 7 }, (_, index) => {
    const angle = (index / 7) * Math.PI * 2;
    const [x, y] = [Math.cos(angle), Math.sin(angle)];
    return `<circle class="cloud" cx="50" cy="58" r="17" fill="${index % 2 ? "#fff" : "#dfe6f3"}" style="--x:${(x * 30).toFixed(0)}px;--y:${(y * 26).toFixed(0)}px"/>`;
  }).join(""),
  magic: `<ellipse class="gate" cx="50" cy="92" rx="38" ry="7" fill="none" stroke="var(--kp-pop)" stroke-width="3" stroke-dasharray="9 5"/><g fill="var(--kp-pop)" stroke="var(--kp-ink)" stroke-width=".8">${Array.from(
    { length: 8 },
    (_, index) => {
      const angle = (index / 8) * Math.PI * 2;
      return `<g class="spark" style="--turn:${index * 45}deg;animation-delay:${index * 18}ms">${star(50 + Math.cos(angle) * 26, 52 + Math.sin(angle) * 30, index % 2 ? 6 : 9)}</g>`;
    },
  ).join("")}</g>`,
  tech: `<defs><linearGradient id="kw-beam" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--kp-pop)" stop-opacity="0"/><stop offset=".35" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="var(--kp-pop)" stop-opacity=".75"/></linearGradient></defs><path class="column" d="M36 0H64L74 98H26Z" fill="url(#kw-beam)"/>${[0, 1, 2].map((index) => `<ellipse class="ring" cx="50" cy="94" rx="34" ry="7" fill="none" stroke="${index % 2 ? "#fff" : "var(--kp-pop)"}" stroke-width="3" style="animation-delay:${index * 80}ms"/>`).join("")}<g fill="var(--kp-main)" stroke="var(--kp-ink)" stroke-width=".8">${[
    [30, 80, 6],
    [44, 66, 5],
    [68, 78, 7],
    [60, 48, 5],
    [36, 44, 5],
    [72, 58, 4],
  ]
    .map(
      ([x, y, size], index) =>
        `<rect class="bit" x="${x}" y="${y}" width="${size}" height="${size}" style="animation-delay:${index * 25}ms"/>`,
    )
    .join("")}</g>`,
};

export const PET_BODY_STYLES = `${VEHICLE_STYLES}${MOOD_STYLES}
@keyframes kw-puff{35%{transform:scale(1.14,.84)}to{transform:scale(0);opacity:0}}
@keyframes kw-magic{30%{transform:scale(1.08) rotate(-14deg)}to{transform:scale(0) rotate(230deg);opacity:0}}
@keyframes kw-tech{30%{transform:scale(1.1,.94);filter:brightness(1.35)}70%{transform:scale(.3,1.15);filter:brightness(2.4);opacity:.9}to{transform:scale(.03,1.4);filter:brightness(4);opacity:0}}
[data-pet-warp]{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
[data-pet-warp] *{animation-duration:${WARP_MS}ms;animation-timing-function:ease-out;animation-fill-mode:both;transform-box:fill-box;transform-origin:center}
[data-pet-warp] .cloud{animation-name:kw-cloud}
@keyframes kw-cloud{from{transform:scale(.3);opacity:0}40%{transform:translate(calc(var(--x)*.6),calc(var(--y)*.6));opacity:1}to{transform:translate(var(--x),var(--y)) scale(.4);opacity:0}}
[data-pet-warp] .gate{animation-name:kw-gate}
@keyframes kw-gate{from{transform:scale(.2);opacity:0}50%{transform:scale(1) rotate(12deg);opacity:1}to{transform:scale(.6);opacity:0}}
[data-pet-warp] .spark{animation-name:kw-spark}
@keyframes kw-spark{from{transform:scale(0)}45%{transform:scale(1.2) rotate(60deg);opacity:1}to{transform:scale(.2) rotate(140deg);opacity:0}}
[data-pet-warp] .column{animation-name:kw-column}
@keyframes kw-column{from{transform:scaleX(.1);opacity:0}45%{transform:none;opacity:.85}to{transform:scaleX(.05);opacity:0}}
[data-pet-warp] .ring{animation-name:kw-ring}
@keyframes kw-ring{from{transform:none;opacity:0}25%{opacity:1}to{transform:translateY(-86px) scale(.7);opacity:0}}
[data-pet-warp] .bit{animation-name:kw-bit}
@keyframes kw-bit{from{transform:none;opacity:0}30%{opacity:1}to{transform:translateY(-52px) rotate(90deg) scale(.4);opacity:0}}
@media (prefers-reduced-motion:reduce){[data-pet-warp]{display:none}[data-pet-body]{animation:none!important}}`;

/**
 * A pet or a helper with what K-code does to it: it vanishes and appears, or sits in a vehicle.
 * Needs PET_BODY_STYLES in its document. Its children stay mounted through all of that.
 */
export function PetBody({
  warp,
  warpStyle,
  ride = null,
  mood = null,
  facing = "right",
  look,
  children,
}: {
  readonly warp: "out" | "in" | null;
  readonly warpStyle: WarpStyle;
  readonly ride?: VehicleName | null;
  readonly mood?: PetMood | null;
  readonly facing?: ModMotion["facing"];
  readonly look: PetLook;
  readonly children: ReactNode;
}) {
  const vehicle = ride === null ? null : VEHICLES[ride];
  const layer = (place: "behind" | "before") => (
    <svg
      key={`${place} ${ride}`}
      aria-hidden
      data-pet-vehicle=""
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMax meet"
      style={{ ...lookStyle(look), scale: facing === "left" ? "-1 1" : undefined }}
      dangerouslySetInnerHTML={{ __html: vehicle?.[place] ?? "" }}
    />
  );
  return (
    <>
      <div
        ref={(element) => {
          if (element && (vehicle || mood)) runAgentEffectClock(element.ownerDocument);
        }}
        data-pet-body=""
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          transformOrigin: "50% 80%",
          animation: warp
            ? `kw-${warpStyle} ${WARP_MS}ms ease-in both${warp === "in" ? " reverse" : ""}`
            : undefined,
        }}
      >
        {vehicle ? layer("behind") : null}
        <div
          style={{
            position: "relative",
            width: "100%",
            height: "100%",
            transformOrigin: "50% 100%",
            transition: "transform .25s cubic-bezier(.3,1.4,.5,1)",
            transform: vehicle
              ? `translateY(${-vehicle.rider.up * 100}%) scale(${vehicle.rider.scale})`
              : undefined,
          }}
        >
          <div
            data-pet-floats={vehicle?.floats ? "" : undefined}
            data-pet-feels={mood ?? undefined}
            style={{ position: "relative", width: "100%", height: "100%" }}
          >
            {children}
          </div>
        </div>
        {vehicle ? layer("before") : null}
        {mood ? (
          <svg
            key={mood}
            aria-hidden
            data-pet-mood=""
            viewBox="0 0 100 34"
            style={lookStyle(look)}
            dangerouslySetInnerHTML={{ __html: MOODS[mood] }}
          />
        ) : null}
      </div>
      {warp ? (
        <svg
          key={warp}
          aria-hidden
          data-pet-warp=""
          viewBox="0 0 100 100"
          style={lookStyle(look)}
          dangerouslySetInnerHTML={{ __html: EFFECTS[warpStyle] }}
        />
      ) : null}
    </>
  );
}
