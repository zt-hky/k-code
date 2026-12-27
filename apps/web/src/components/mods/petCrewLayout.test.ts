import { describe, expect, it } from "vite-plus/test";

import { crewLayout } from "./petCrewLayout";

describe("crewLayout", () => {
  it("gives every helper a place of its own within the room, however many there are", () => {
    for (const room of [400, 1200]) {
      for (let count = 1; count <= 60; count += 1) {
        const { places, width } = crewLayout(count, room);
        expect(places).toHaveLength(count);
        const spots = places.map(({ far, lift }) => `${far.toFixed(1)}:${lift.toFixed(1)}`);
        expect(new Set(spots).size).toBe(count);
        expect(width).toBeLessThanOrEqual(room + 8);
      }
    }
  });
});
