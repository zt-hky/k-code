import { describe, expect, it } from "vite-plus/test";

import { filterSkills, skillMention, skillName } from "./ompSkills.logic";

describe("ompSkills.logic", () => {
  it("names a skill by its id without the kind prefix", () => {
    expect(skillName({ id: "skill:review" })).toBe("review");
    expect(skillName({ id: "review" })).toBe("review");
  });

  it("separates a mention from typed text but not from an empty or spaced prompt", () => {
    expect(skillMention("", "review")).toBe("/skill:review ");
    expect(skillMention("fix this", "review")).toBe(" /skill:review ");
    expect(skillMention("fix this ", "review")).toBe("/skill:review ");
  });

  it("matches every query word across name, description and source", () => {
    const skills = [
      { id: "skill:review", displayName: "review", description: "Check a diff", sourceName: "pi" },
      { id: "skill:deploy", displayName: "deploy", sourceName: "claude" },
    ];
    expect(filterSkills(skills, "check pi").map(skillName)).toEqual(["review"]);
    expect(filterSkills(skills, "")).toBe(skills);
  });
});
