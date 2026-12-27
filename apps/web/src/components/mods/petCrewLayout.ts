import type { Spot } from "./petPath";

/** Where the pet stands: the side of its feet that its helpers line up at. */
export interface CrewSpot extends Spot {
  /** One unit of a pet 104 high. */
  readonly unit: number;
  readonly side: -1 | 1;
  /** How far the screen goes on that side, in units. */
  readonly room: number;
}

export interface CrewPlace {
  /** From the pet to the helper, in units. */
  readonly far: number;
  readonly lift: number;
  readonly scale: number;
  /** Counted from the front. */
  readonly row: number;
}

export interface CrewLayout {
  readonly width: number;
  readonly height: number;
  readonly places: ReadonlyArray<CrewPlace>;
}

export const HELPER = 46;
/** What the pet itself works at stands in between. */
const GAP = 74;
/** Room to jump, and for the signs over their heads. */
const HEADROOM = 34;
const ROW = 24;
const SIZES = [1, 0.96, 0.85, 0.76] as const;

/**
 * A few helpers stand in a line. More of them line up as for a class photo: rows behind each other,
 * each a little higher and smaller, shifted by half a place so that every face shows.
 */
export function crewLayout(count: number, room: number): CrewLayout {
  const rows = count <= 4 ? 1 : count <= 12 ? 2 : count <= 24 ? 3 : 4;
  const inRow = Math.ceil(count / rows);
  const size = SIZES[rows - 1]!;
  const wanted = (inRow + (rows > 1 ? 0.5 : 0)) * (rows > 1 ? 42 : 68) * size;
  const fit = Math.max(0.35, Math.min(1, (room - GAP) / Math.max(1, wanted)));
  const step = (rows > 1 ? 42 : 68) * size * fit;
  return {
    width: GAP + wanted * fit + 8,
    height: (HELPER + (rows - 1) * ROW) * size + HEADROOM,
    places: Array.from({ length: count }, (_, index) => {
      const row = Math.floor(index / inRow);
      return {
        far: GAP + ((index % inRow) + (row % 2) / 2) * step,
        lift: row * ROW * size * fit,
        scale: size * fit * (1 - 0.07 * row),
        row,
      };
    }),
  };
}
