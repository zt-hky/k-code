import type { InstalledMod } from "@t3tools/contracts/mods";
import { type CSSProperties, useEffect, useState } from "react";

/** What K-code draws around a pet takes after it: its outline, its two main colors, its pixels. */
export interface PetLook {
  readonly ink: string;
  readonly main: string;
  readonly pop: string;
  /** Pixel art. */
  readonly pixel: boolean;
}

type PetColors = Omit<PetLook, "pixel">;

const PLAIN: PetColors = { ink: "#33415c", main: "#83a9d9", pop: "#f0a04b" };
const SVG_URL = "data:image/svg+xml;base64,";

const SIDE = 48;
const HUES = 24;

type Hsl = readonly [hue: number, saturation: number, lightness: number];

function toHsl(red: number, green: number, blue: number): Hsl {
  const [r, g, b] = [red / 255, green / 255, blue / 255];
  const most = Math.max(r, g, b);
  const least = Math.min(r, g, b);
  const lightness = (most + least) / 2;
  const chroma = most - least;
  if (chroma === 0) return [0, 0, lightness];
  const hue =
    most === r
      ? ((g - b) / chroma + 6) % 6
      : most === g
        ? (b - r) / chroma + 2
        : (r - g) / chroma + 4;
  return [hue * 60, chroma / (1 - Math.abs(2 * lightness - 1)), lightness];
}

const css = ([hue, saturation, lightness]: Hsl) =>
  `hsl(${Math.round(hue)} ${Math.round(saturation * 100)}% ${Math.round(lightness * 100)}%)`;

const between = (least: number, value: number, most: number) =>
  Math.max(least, Math.min(value, most));

function average(pixels: ReadonlyArray<readonly [number, number, number]>): Hsl {
  const sum = [0, 0, 0];
  for (const pixel of pixels) for (const channel of [0, 1, 2]) sum[channel]! += pixel[channel]!;
  const count = Math.max(1, pixels.length);
  return toHsl(sum[0]! / count, sum[1]! / count, sum[2]! / count);
}

/** Reads the colors off the pet's picture, `SIDE` pixels wide and high. */
function colorsOf(data: Uint8ClampedArray): PetColors {
  const solid = (index: number) => data[index * 4 + 3]! > 200;
  const colored: Array<{ readonly rgb: readonly [number, number, number]; readonly hsl: Hsl }> = [];
  const edge: Array<readonly [number, number, number]> = [];
  for (let index = 0; index < SIDE * SIDE; index += 1) {
    if (!solid(index)) continue;
    const rgb = [data[index * 4]!, data[index * 4 + 1]!, data[index * 4 + 2]!] as const;
    colored.push({ rgb, hsl: toHsl(...rgb) });
    const x = index % SIDE;
    const beside = [
      x > 0 ? index - 1 : -1,
      x < SIDE - 1 ? index + 1 : -1,
      index - SIDE,
      index + SIDE,
    ];
    if (beside.some((next) => next < 0 || next >= SIDE * SIDE || !solid(next))) edge.push(rgb);
  }
  if (colored.length < 40) return PLAIN;

  const bins = Array.from({ length: HUES }, () => ({ weight: 0, rgb: [] as typeof edge }));
  let chroma = 0;
  for (const { rgb, hsl } of colored) {
    const strength = hsl[1] * (1 - Math.abs(2 * hsl[2] - 1));
    chroma += strength;
    if (strength < 0.12) continue;
    const bin = bins[Math.floor((hsl[0] / 360) * HUES) % HUES]!;
    bin.weight += strength;
    bin.rgb.push(rgb);
  }
  const strongest = (allowed: (hue: number) => boolean) =>
    bins.reduce(
      (best, { weight }, hue) => (allowed(hue) && weight > (bins[best]?.weight ?? 0) ? hue : best),
      -1,
    );

  const first = strongest(() => true);
  // A pet of black, white and grey stays so, and only its accent has a color.
  const grey = first === -1 || chroma / colored.length < 0.09;
  const middle = colored.filter(({ hsl }) => hsl[2] > 0.18 && hsl[2] < 0.85).map(({ rgb }) => rgb);
  const [hue, saturation, lightness] = average(grey ? middle : bins[first]!.rgb);
  const main: Hsl = [
    hue,
    grey ? Math.min(saturation, 0.18) : saturation,
    between(0.45, lightness, 0.72),
  ];

  const apart = (other: number) => {
    const distance = Math.abs(other - first);
    return grey || Math.min(distance, HUES - distance) >= 3;
  };
  const second = strongest(apart);
  const isClear = second !== -1 && bins[second]!.weight > (grey ? 0.4 : bins[first]!.weight * 0.03);
  const accent: Hsl = isClear ? average(bins[second]!.rgb) : [hue + 180, 0.5, 0.6];
  const pop: Hsl = [accent[0], Math.max(0.5, accent[1]), between(0.5, accent[2], 0.7)];

  // An outline is darker than what it holds. A pet without one gets a soft line of its own color.
  const [edgeHue, edgeSaturation, edgeLightness] = average(edge);
  const outlined = edgeLightness < 0.36 && edgeLightness < main[2] - 0.12;
  const ink: Hsl = outlined
    ? [edgeHue, Math.min(edgeSaturation, 0.6), between(0.08, edgeLightness * 0.75, 0.24)]
    : [hue, Math.min(main[1], 0.55), 0.3];
  return { ink: css(ink), main: css(main), pop: css(pop) };
}

const read = new Map<string, Promise<PetColors>>();

async function readColors(icon: string): Promise<PetColors> {
  const image = new Image();
  image.src = icon;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) return PLAIN;
  pen.drawImage(image, 0, 0, SIDE, SIDE);
  return colorsOf(pen.getImageData(0, 0, SIDE, SIDE).data);
}

/** The colors the pet names, or those of its icon, which is read once. */
export function usePetLook({ manifest: { pet, look }, icon }: InstalledMod): PetLook {
  const [found, setFound] = useState<{
    readonly icon: string;
    readonly colors: PetColors;
  } | null>(null);
  const unread = pet && !look ? icon : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the browser decodes the picture asynchronously
  useEffect(() => {
    if (unread === undefined) return;
    let gone = false;
    let reading = read.get(unread);
    if (!reading) read.set(unread, (reading = readColors(unread).catch(() => PLAIN)));
    void reading.then((colors) => {
      if (!gone) setFound({ icon: unread, colors });
    });
    return () => {
      gone = true;
    };
  }, [unread]);
  const pixel =
    icon !== undefined &&
    icon.startsWith(SVG_URL) &&
    atob(icon.slice(SVG_URL.length)).includes('shape-rendering="crispEdges"');
  return { ...(look ?? (found?.icon === icon ? found?.colors : undefined) ?? PLAIN), pixel };
}

export const lookStyle = ({ ink, main, pop }: PetLook) =>
  ({ "--kp-ink": ink, "--kp-main": main, "--kp-pop": pop }) as CSSProperties;
