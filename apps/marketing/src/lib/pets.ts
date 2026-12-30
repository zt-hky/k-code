// The pixel pets that ship with K-code, drawn from the same data the app uses.
// Pixel art by M.H. Afifi, MIT: https://github.com/M-H-AFIFI/desktop-pets
import sharp from "sharp";

import { PIXEL_PETS_JSON } from "../../../server/src/mods/builtin/pixelPetsArt.ts";

type Move = readonly [ms: number, width: number, height: number, runs: string];
type Art = readonly [
  colors: Readonly<Record<string, string>>,
  moves: Readonly<Record<string, Move>>,
];

const { fx: _signs, ...ART } = JSON.parse(PIXEL_PETS_JSON) as Record<string, Art>;

/** One sheet cell; pets stand on its bottom edge. */
const CELL = 24;
/** Frames per move on the sheet: columns 0 to 3 are at rest, 4 to 7 happy. */
const FRAMES = 4;

export const PETS = Object.entries(ART).map(([id, [, moves]]) => ({
  id,
  name: id.charAt(0).toUpperCase() + id.slice(1),
  frameMs: moves.idle![0],
}));

export async function petSheet(): Promise<Buffer> {
  const width = CELL * FRAMES * 2;
  const pixels = Buffer.alloc(width * CELL * PETS.length * 4);
  PETS.forEach(({ id }, row) => {
    const [colors, moves] = ART[id]!;
    [moves.idle!, moves.happy ?? moves.idle!].forEach(([, w, h, runs], group) => {
      const keys = [...runs.matchAll(/(\d*)([a-zA-Z.])/g)].flatMap(([, n, key]) =>
        Array<string>(n ? Number(n) : 1).fill(key!),
      );
      const count = Math.floor(keys.length / (w * h));
      for (let f = 0; f < FRAMES; f++) {
        const start = (f % count) * w * h;
        for (let i = 0; i < w * h; i++) {
          const key = keys[start + i]!;
          if (key === ".") continue;
          const x = (group * FRAMES + f) * CELL + Math.floor((CELL - w) / 2) + (i % w);
          const y = row * CELL + CELL - h + Math.floor(i / w);
          pixels.writeUInt32BE(Number.parseInt(`${colors[key]}ff`, 16), (y * width + x) * 4);
        }
      }
    });
  });
  return sharp(pixels, { raw: { width, height: CELL * PETS.length, channels: 4 } })
    .png({ palette: true })
    .toBuffer();
}
