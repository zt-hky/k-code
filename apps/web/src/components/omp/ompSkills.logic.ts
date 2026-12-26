import type { AcpRegistryExtension } from "@t3tools/contracts/acpRegistry";

/** The name omp knows a skill by: the item id without its `skill:` kind prefix. */
export function skillName(item: Pick<AcpRegistryExtension, "id">): string {
  return item.id.startsWith("skill:") ? item.id.slice("skill:".length) : item.id;
}

export function filterSkills<
  T extends Pick<AcpRegistryExtension, "id" | "displayName" | "description" | "sourceName">,
>(skills: ReadonlyArray<T>, query: string): ReadonlyArray<T> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return skills;
  return skills.filter((skill) => {
    const text =
      `${skillName(skill)} ${skill.displayName} ${skill.description ?? ""} ${skill.sourceName}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** The text that appends a `/skill:name` mention to a prompt, separated from what is already typed. */
export function skillMention(prompt: string, name: string): string {
  const separator = prompt === "" || /\s$/.test(prompt) ? "" : " ";
  return `${separator}/skill:${name} `;
}
