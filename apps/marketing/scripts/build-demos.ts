// Turns demos/*.ui.html into the pages the start page shows live, with the code the app itself uses:
//   node scripts/build-demos.ts
// The output in public/demos is committed, because the site builds without the app's dependencies.
import * as NodeFS from "node:fs";

import {
  HTML_RENDER_CONTAIN_SCROLL_FRAGMENT,
  htmlRenderTheme,
  htmlRenderThemeFragment,
  injectHtmlRenderBootstrap,
} from "../../../packages/shared/src/htmlRender.ts";
import {
  uiDocument,
  uiMarkupProblems,
} from "../../../packages/shared/src/htmlRender/ui/document.ts";
import { T3_CODE_DARK_THEME_COLORS } from "../../../packages/shared/src/themePalettes.ts";

const TITLES: Readonly<Record<string, string>> = {
  release: "How a deploy goes unnoticed",
  cost: "What growth would cost",
  choose: "Pick a home screen",
  triage: "Pick what to fix",
};
const site = new URL("../", import.meta.url);
NodeFS.mkdirSync(new URL("public/demos/", site), { recursive: true });
// What the app appends to a page's address: its theme, and that the page may not scroll the host.
const fragment =
  htmlRenderThemeFragment(htmlRenderTheme(T3_CODE_DARK_THEME_COLORS, "dark")) +
  HTML_RENDER_CONTAIN_SCROLL_FRAGMENT;
NodeFS.writeFileSync(
  new URL("demos/frame.json", site),
  `${JSON.stringify({ fragment }, null, 2)}\n`,
);
for (const [name, title] of Object.entries(TITLES)) {
  // Diagrams end their lines with ";", because the formatter wraps the text of an element anywhere.
  const markup = NodeFS.readFileSync(new URL(`demos/${name}.ui.html`, site), "utf8").replace(
    /<flow[^>]*>[^<]*/g,
    (flow) => flow.replace(/\s+/g, " "),
  );
  const problems = uiMarkupProblems(markup);
  if (problems.length > 0) throw new Error(`${name}: ${problems.join(" ")}`);
  // The glass look blurs a background that is already smooth: nothing to see, but phones scroll worse.
  const html = injectHtmlRenderBootstrap(await uiDocument({ markup, title })).replace(
    /backdrop-filter:[^;}]+;?/g,
    "",
  );
  NodeFS.writeFileSync(new URL(`public/demos/${name}.html`, site), html);
  console.log(name, `${Math.round(html.length / 1024)} kB`);
}
