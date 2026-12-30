import type { MarkdownInstance } from "astro";

import { DOCS } from "../lib/docs";

const pages = import.meta.glob<MarkdownInstance<Record<string, unknown>>>("./docs/**/*.md", {
  eager: true,
});

/** What the docs search looks through: one entry per page, fetched when the dialog first opens. */
export function GET(): Response {
  const entries = DOCS.map(({ slug, title, group }) => {
    const page = pages[`./docs/${slug}.md`]!;
    return {
      title,
      group,
      url: `/docs/${slug}/`,
      text: page
        .rawContent()
        .replace(/\]\([^)]*\)|[#*`|[\]>]/g, " ")
        .replace(/\s+/g, " ")
        .toLowerCase(),
      headings: page.getHeadings().map(({ text, slug: id }) => ({ text, slug: id })),
    };
  });
  return Response.json(entries);
}
