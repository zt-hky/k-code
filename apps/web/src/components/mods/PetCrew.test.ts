import { describe, expect, it } from "vite-plus/test";

import { welcome } from "./PetCrew";

describe("welcome", () => {
  it("brings one helper per subagent, keeps the finished ones, and gives nobody another look", () => {
    const first = welcome({ thread: null, list: [] }, "a", ["one", "two", "three"]);
    expect(first.list).toEqual([
      { id: "one", kind: 0 },
      { id: "two", kind: 1 },
      { id: "three", kind: 2 },
    ]);
    expect(welcome(first, "a", ["three"])).toBe(first);

    const left = { ...first, list: first.list.filter(({ id }) => id !== "one") };
    expect(welcome(left, "a", ["two", "three", "four"]).list).toEqual([
      { id: "two", kind: 1 },
      { id: "three", kind: 2 },
      { id: "four", kind: 0 },
    ]);
  });

  it("starts over in another thread", () => {
    const here = welcome({ thread: null, list: [] }, "a", ["one"]);
    expect(welcome(here, "b", ["two"]).list).toEqual([{ id: "two", kind: 0 }]);
    expect(welcome(here, "b", []).list).toEqual([]);
  });
});
