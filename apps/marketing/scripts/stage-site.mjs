// Stages generated inputs for the site build:
//   - public/brand/*: logo assets from assets/brand (owned by the brand slice)
//   - src/pages/docs/**.md: one page per entry in src/lib/docs.ts, sourced from docs/user (adapted)
//     or apps/marketing/docs (authored). Both outputs are gitignored.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import { DOCS } from "../src/lib/docs.ts";
import { buildChangelogMarkdown } from "./github-changelog.mjs";

const marketingDir = NodePath.dirname(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)));
const repoRoot = NodePath.dirname(NodePath.dirname(marketingDir));
const publicDir = NodePath.join(marketingDir, "public");
const brandDir = NodePath.join(repoRoot, "assets", "brand");
const userDocsDir = NodePath.join(repoRoot, "docs", "user");
const siteDocsDir = NodePath.join(marketingDir, "docs");
const pagesDocsDir = NodePath.join(marketingDir, "src", "pages", "docs");
// Images copied from docs/user/images; Astro does not route folders that start with "_".
const pageImagesDir = NodePath.join(pagesDocsDir, "_images");
const shotsDir = NodePath.join(marketingDir, "src", "assets", "shots");
const GITHUB = "https://github.com/zt-hky/k-code";

function copyIfExists(from, to) {
  if (!NodeFS.existsSync(from)) return false;
  NodeFS.mkdirSync(NodePath.dirname(to), { recursive: true });
  NodeFS.copyFileSync(from, to);
  return true;
}

// brand assets
NodeFS.rmSync(NodePath.join(publicDir, "brand"), { recursive: true, force: true });
for (const name of NodeFS.existsSync(brandDir) ? NodeFS.readdirSync(brandDir) : []) {
  if (name.endsWith(".svg") || name === "palette.json") {
    copyIfExists(NodePath.join(brandDir, name), NodePath.join(publicDir, "brand", name));
  }
}
const png = (size) => NodePath.join(brandDir, "png", `${size}.png`);
const pngNamed = (size) => NodePath.join(brandDir, "png", `kcode-${size}.png`);
const pickPng = (size) => (NodeFS.existsSync(png(size)) ? png(size) : pngNamed(size));
copyIfExists(NodePath.join(brandDir, "kcode-mark.svg"), NodePath.join(publicDir, "favicon.svg"));
if (
  !copyIfExists(NodePath.join(brandDir, "favicon.ico"), NodePath.join(publicDir, "favicon.ico"))
) {
  copyIfExists(
    NodePath.join(brandDir, "png", "favicon.ico"),
    NodePath.join(publicDir, "favicon.ico"),
  );
}
copyIfExists(pickPng(180), NodePath.join(publicDir, "apple-touch-icon.png"));
copyIfExists(pickPng(512), NodePath.join(publicDir, "og.png"));

// docs
const fileToSlug = new Map([
  ["README.md", "introduction"],
  ["install.md", "install"],
  ["remote-access.md", "features/remote-access"],
  ["updating.md", "updating"],
  ["faq.md", "faq"],
  ["prompt-links.md", "features/prompt-links"],
]);
for (const entry of DOCS) {
  const [kind, file] = entry.source.split(":");
  if (kind === "user") fileToSlug.set(file, entry.slug);
}

// Sentences in docs/user that are wrong for K-code but sit next to text worth keeping: T3's hosted
// services, store apps, nightly builds and npm packages do not exist for this fork. Each pair is
// [find, replacement], applied after the product renaming so replacements can say "T3 Code"; a find
// that no longer matches warns so the list cannot rot silently.
const FORK_EDITS = {
  "appearance.md": [
    [
      " Hosted `app.t3.codes` and remote connections do not apply them.",
      " Remote connections do not apply them.",
    ],
  ],
  "background-service.md": [
    ["sign in to K-code Connect, or run", "run"],
    [
      /^With K-code Connect on, .*$/m,
      "Direct connections use plain HTTP, so use them only on a network you trust.",
    ],
    ["over your LAN or tailnet without K-code Connect, run", "over your LAN or tailnet, run"],
    ["switch tracks with `--channel nightly`, or downgrade", "or downgrade"],
  ],
  "cli.md": [
    [", or `kcode`)", ")"],
    [
      "remote access (K-code Connect and/or LAN) plus background service (`--connect`, ",
      "LAN access plus background service (",
    ],
    ["sessions, and K-code Connect device approvals (", "and sessions ("],
    [
      "`session list/revoke/issue`, `connect-device list/approve/revoke`",
      "`session list/revoke/issue`",
    ],
    ["(`--channel nightly`, ", "("],
  ],
  "composer.md": [
    [" and K-code Connect sign-out (restored when signing back into the same account)", ""],
  ],
  "custom-frontends.md": [
    [" See the [limits on T3 Tools’ liability](https://t3.codes/terms-of-service#liability).", ""],
    ["v0.1.16-nightly.20261208.5905", "v0.1.15"],
    ["~/projects/t3code/", "~/projects/k-code/"],
  ],
  "devices.md": [["over LAN, Tailscale, and K-code Connect", "over LAN and Tailscale"]],
  "home-screen-widgets.md": [
    [
      "Placing a widget also needs the next version of the K-code mobile app; the current App Store and Google Play release cannot place them yet.",
      "Placing a widget needs the K-code phone app, which has no store listing: [build it from source](./install.md#mobile-app).",
    ],
  ],
  "managed-policy.md": [
    ["### Clients and K-code Connect", "### Clients"],
    ["Tailscale Serve/K-code Connect, and refuses", "Tailscale Serve, and refuses"],
    ["(does not control `app.t3.codes` or mobile)", "(does not control mobile)"],
  ],
  "outside-agents.md": [
    ["ChatGPT, or any OAuth-capable MCP client", "or any OAuth-capable MCP client"],
    [
      "require **K-code Connect** enabled on the environment.",
      "need T3's hosted relay, which K-code builds do not include.",
    ],
    [" Use `kcode mcp url --json` to also see whether the URL uses K-code Connect.", ""],
    ["it is the K-code Connect address when the tunnel is on, otherwise a", "it is a"],
    ["### CLI clients and ChatGPT", "### CLI clients"],
    ["**ChatGPT / other OAuth MCP clients**", "**Other OAuth MCP clients**"],
    ["via your K-code Connect account, an", "via an"],
  ],
  "project-settings.md": [
    [
      "A public URL requires a [K-code Connect](./remote-access.md) tunnel; click",
      "A public URL needs T3's hosted relay, which K-code builds do not include. Click",
    ],
  ],
  "telemetry.md": [
    [
      "Choose **Off**, **Minimal** (the default), or **Full** for telemetry.",
      "K-code is a fork of T3 Code and sends usage events to the T3 Code ingest service ([where data goes](#where-data-goes-and-how-long-we-keep-it)). Choose **Off**, **Minimal** (the default), or **Full** for telemetry.",
    ],
    [" [K-code Connect diagnostics](#separate-diagnostics) are also on.", ""],
    ["its devices and K-code Connect account.", "its devices."],
    [
      /^- \*\*Device and account IDs\.\*\*.*$/m,
      "- **Device IDs.** As a client connects, it can give the host a hash of a random device ID. The host sends it to ingest only in a link event, and ingest replaces it with a keyed hash before storing it.",
    ],
    [/^- stop \[agent activity\]\(#agent-activity-for-mobile-notifications\).*\n/m, ""],
    ["provider requests, K-code Connect, and update checks", "provider requests and update checks"],
    [
      "## Where data goes and how long we keep it\n",
      '## Where data goes and how long we keep it\n\nK-code keeps the T3 Code telemetry defaults. T3 Tools, the company behind T3 Code, receives and keeps this data, not the K-code maintainers. In this section and the next, "we" means T3 Tools.\n',
    ],
  ],
  "welcome-page.md": [
    ["and connect the mobile app.", "and connect a phone."],
    [
      /^Select \*\*Set up\*\* to scan the QR code.*$/m,
      "K-code has no store listing for its phone app, so do not use the store QR codes: those apps are T3 Code. Open K-code in the phone's browser, or [build the app from source](./install.md#mobile-app), and pair with a code from **Settings → Sharing & access**.",
    ],
  ],
};

function applyForkEdits(file, text) {
  for (const [find, replacement] of FORK_EDITS[file] ?? []) {
    const next = text.replace(find, replacement);
    if (next === text) console.warn(`docs/user/${file}: fork edit no longer matches: ${find}`);
    text = next;
  }
  return text;
}

// Hosted T3 services (T3 Connect, T3 Chat, app.t3.codes) do not exist for K-code: drop the
// paragraphs, list items, table rows and sections that describe them.
const HOSTED = /T3 Connect|K-code Connect|T3 Chat|app\.t3\.codes|t3-connect/i;
const LIST_ITEM = /^(\s*)(?:[-*+]|\d+\.) /;

function filterBlock(block) {
  if (!block.some((l) => HOSTED.test(l))) return block;
  if (block[0].startsWith("|")) {
    const rows = block.filter((l) => !HOSTED.test(l));
    return rows.length > 2 ? rows : [];
  }
  if (!block.some((l) => LIST_ITEM.test(l))) return [];
  // A list: each item with its wrapped lines is a unit, and a dropped item takes its children along.
  const units = [];
  for (const line of block) {
    const item = LIST_ITEM.exec(line);
    if (item || units.length === 0)
      units.push({ indent: item ? item[1].length : -1, lines: [line] });
    else units.at(-1).lines.push(line);
  }
  const kept = [];
  let dropped = null;
  for (const unit of units) {
    if (dropped !== null && unit.indent > dropped) continue;
    dropped = null;
    if (unit.lines.some((l) => HOSTED.test(l))) dropped = unit.indent;
    else kept.push(...unit.lines);
  }
  return kept;
}

/** Calls `visit` with each line and the level of the heading on it, ignoring fenced code. */
function eachLine(text, visit) {
  let fenced = false;
  for (const line of text.split("\n")) {
    const fence = /^\s*```/.test(line);
    if (fence) fenced = !fenced;
    visit(line, fenced || fence ? 0 : (/^(#{1,6}) /.exec(line)?.[1].length ?? 0), fenced);
  }
}

function dropHostedBlocks(text) {
  const kept = [];
  let skipLevel = 0;
  let block = [];
  const flush = () => {
    const lines = block.length > 0 ? filterBlock(block) : [];
    if (lines.length > 0) kept.push(...lines, "");
    block = [];
  };
  eachLine(text, (line, level, fenced) => {
    if (level) {
      flush();
      if (skipLevel && level <= skipLevel) skipLevel = 0;
      if (!skipLevel && HOSTED.test(line)) skipLevel = level;
      if (!skipLevel) kept.push(line, "");
      return;
    }
    if (skipLevel) return;
    if (!fenced && line.trim() === "") flush();
    else block.push(line);
  });
  flush();
  return kept.join("\n");
}

/** Removes headings whose whole section was filtered away. */
function dropEmptySections(text) {
  const lines = [];
  eachLine(text, (line, level) => lines.push({ line, level }));
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const { level } = lines[i];
    if (!level) continue;
    let next = i + 1;
    while (next < lines.length && lines[next].line.trim() === "") next += 1;
    if (next === lines.length || (lines[next].level && lines[next].level <= level)) {
      lines.splice(i, next - i);
    }
  }
  return lines.map((l) => l.line).join("\n");
}

const CLI_COMMANDS =
  "app|auth|browser|connect|doctor|environment|feedback|help|install|mcp|pair|policy|project|serve|service|start|status|theme|thread|trace|triage|uninstall|up|update|usage|workflow";
// `t3` followed by a subcommand, flag or path. `mcp add t3 …` names an MCP server, not the command.
const T3_COMMAND = new RegExp(
  String.raw`(?<![\w./-]|mcp add )t3 (?=(?:${CLI_COMMANDS})\b|--|<|\[|\.{1,2}/)`,
  "g",
);

function rewriteLinks(text) {
  return text.replace(
    /\]\((?![a-z]+:|[#/])([^)#\s]+\.md)(#[^)\s]*)?\)/g,
    (_m, target, hash = "") => {
      const path = NodePath.posix.join("docs/user", target);
      const slug = path.startsWith("docs/user/") && fileToSlug.get(path.slice("docs/user/".length));
      return slug ? `](/docs/${slug}/${hash})` : `](${GITHUB}/blob/main/${path}${hash})`;
    },
  );
}

function copyImages(text, pageDir) {
  return text.replace(/\]\(\.\/images\/([^)\s]+)\)/g, (_m, name) => {
    const target = NodePath.join(pageImagesDir, name);
    if (!copyIfExists(NodePath.join(userDocsDir, "images", name), target)) {
      throw new Error(`docs/user/images/${name} does not exist`);
    }
    return `](${relativeLink(pageDir, target)})`;
  });
}

function adapt(file, source, pageDir) {
  // Product + repo naming (docs/user is being reworded in parallel; this is a safety net).
  const named = source
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replaceAll("T3 Code", "K-code")
    .replaceAll("https://github.com/pingdotgg/t3code", GITHUB)
    .replaceAll("pingdotgg/t3code", "zt-hky/k-code")
    .replaceAll("https://t3.codes/install", "https://kcode.agentbox.io.vn/install")
    .replace(/\bnpx t3(@latest)?\b/g, "kcode")
    .replaceAll("`t3`", "`kcode`")
    .replace(T3_COMMAND, "kcode ")
    .replaceAll("T3-owned", "K-code-owned")
    .replaceAll("T3-managed", "K-code-managed")
    .replaceAll("T3 tools", "K-code tools")
    .replaceAll("T3 owns", "K-code owns")
    .replaceAll("T3 data directory", "K-code data directory");
  const filtered = dropEmptySections(dropHostedBlocks(applyForkEdits(file, named)));
  // Drop the leading H1: the layout renders the title itself.
  return copyImages(rewriteLinks(filtered.replace(/^\s*# .*\n+/, "")), pageDir);
}

function relativeLink(fromDir, to) {
  const path = NodePath.relative(fromDir, to).split(NodePath.sep).join("/");
  return path.startsWith(".") ? path : `./${path}`;
}

const missingShots = new Set();
/** A Markdown image for a file in src/assets/shots, or null while the screenshot does not exist. */
function shotImage(file, alt, pageDir) {
  const path = NodePath.join(shotsDir, file);
  if (NodeFS.existsSync(path)) return `![${alt}](${relativeLink(pageDir, path)})`;
  missingShots.add(file);
  return null;
}

function resolveInlineShots(text, pageDir) {
  return text.replace(/^!\[([^\]]*)\]\(shots\/([^)]+)\)\n\n?/gm, (_m, alt, file) => {
    const image = shotImage(file, alt, pageDir);
    return image ? `${image}\n\n` : "";
  });
}

/** Puts the image after the first paragraph of prose. */
function insertShot(text, image) {
  const blocks = text.split("\n\n");
  let fenced = false;
  const at = blocks.findIndex((block) => {
    const prose = !fenced && /^(?![#>|`!<\s]|[-*+] |\d+\. )/.test(block);
    if ((block.match(/^\s*```/gm)?.length ?? 0) % 2 === 1) fenced = !fenced;
    return prose;
  });
  blocks.splice(at + 1, 0, image);
  return blocks.join("\n\n");
}

/** Heading ids the way Astro makes them (GitHub style). */
function headingIds(text) {
  const ids = new Set();
  eachLine(text, (line, level) => {
    if (!level) return;
    const base = line
      .slice(level + 1)
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
      .replaceAll(" ", "-");
    let id = base;
    for (let n = 1; ids.has(id); n += 1) id = `${base}-${n}`;
    ids.add(id);
  });
  return ids;
}

NodeFS.rmSync(pagesDocsDir, { recursive: true, force: true });
const pages = new Map();
for (const entry of DOCS) {
  const [kind, file] = entry.source.split(":");
  const generated = kind === "github";
  const target = NodePath.join(pagesDocsDir, `${entry.slug}.md`);
  const pageDir = NodePath.dirname(target);
  const raw = generated
    ? await buildChangelogMarkdown({ releasesDir: NodePath.join(repoRoot, "docs", "releases") })
    : NodeFS.readFileSync(NodePath.join(kind === "user" ? userDocsDir : siteDocsDir, file), "utf8");
  let body = kind === "user" ? adapt(file, raw, pageDir) : raw;
  if (kind === "site") body = resolveInlineShots(body, pageDir);
  if (entry.shot) {
    const image = shotImage(entry.shot.file, entry.shot.alt, pageDir);
    if (image) body = insertShot(body, image);
  }
  const sourcePath = generated
    ? "docs/releases"
    : kind === "user"
      ? `docs/user/${file}`
      : `apps/marketing/docs/${file}`;
  const frontmatter = [
    "---",
    `layout: ${"../".repeat(entry.slug.split("/").length + 1)}layouts/DocsLayout.astro`,
    `title: ${JSON.stringify(entry.title)}`,
    `slug: ${JSON.stringify(entry.slug)}`,
    `source: ${JSON.stringify(sourcePath)}`,
    `description: ${JSON.stringify(entry.description)}`,
    "---",
    "",
  ].join("\n");
  pages.set(entry.slug, { target, frontmatter, body });
}

// A link to a section that was filtered out, or that the site page does not have, points at the page.
const ids = new Map([...pages].map(([slug, page]) => [slug, headingIds(page.body)]));
for (const [slug, { target, frontmatter, body }] of pages) {
  const linked = body
    .replace(/\]\(\/docs\/([^)#\s]+)\/#([^)\s]+)\)/g, (match, to, hash) =>
      ids.get(to)?.has(hash) ? match : `](/docs/${to}/)`,
    )
    .replace(/\[([^\]]+)\]\(#([^)\s]+)\)/g, (match, label, hash) =>
      ids.get(slug).has(hash) ? match : label,
    );
  NodeFS.mkdirSync(NodePath.dirname(target), { recursive: true });
  NodeFS.writeFileSync(target, frontmatter + linked);
}
if (missingShots.size > 0) {
  console.warn(`missing screenshots, skipped: ${[...missingShots].join(", ")}`);
}
console.log(`staged ${DOCS.length} docs pages`);
