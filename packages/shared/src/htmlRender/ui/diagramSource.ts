/** A `<flow>` or a `<pre class="mermaid">`: its name, attributes and text, in that order for each. */
export const DIAGRAM =
  /<(flow)\b((?:[^"'<>]|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/flow\s*>|<(pre)\b(?=[^>]*(?:>\s*<code\b[^>]*)?\bmermaid\b)((?:[^"'<>]|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/pre\s*>/gi;

export const unescapeMarkup = (text: string) =>
  text
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

/** `text` read from `markup` as plain text, without the source of the diagrams in it. */
export function withoutDiagramSource(text: string, markup: string): string {
  let cleaned = text;
  for (const [, , , flowText, , , preText] of markup.matchAll(DIAGRAM)) {
    const words = unescapeMarkup((flowText ?? preText ?? "").replace(/<\/?[a-z][^>]*>/gi, " "))
      .split(/\s+/)
      .filter((word) => word !== "")
      // Readers differ in the spaces and line breaks they keep.
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (words.length > 0) cleaned = cleaned.replace(new RegExp(words.join("\\s*"), "g"), "\n");
  }
  return cleaned === text ? text : cleaned.replace(/\s*\n\s*/g, "\n").trim();
}
