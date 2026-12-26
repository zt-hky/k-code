import { ui, uiFonts, uiIcons, uiStyle } from "./kit.generated.ts";
import { parseDiagram, type Diagram } from "./diagram.ts";
import { placeDiagram, type PlacedDiagram } from "./diagramLayout.ts";
import {
  splitUiAssignments,
  UI_ASSIGNMENT,
  UI_CHART_TYPES,
  UI_EACH,
  UI_EFFECTS,
  UI_HTML_ELEMENTS,
  UI_KIT_ELEMENTS,
  UI_LOOKS,
  UI_SVG_ELEMENTS,
} from "./elements.ts";
import { compileUiExpression, splitUiTemplate, UI_FUNCTIONS } from "./expression.ts";
import { uiThemeCss } from "./themes.ts";

const KNOWN_ELEMENTS: ReadonlySet<string> = new Set(
  [...UI_HTML_ELEMENTS, ...UI_KIT_ELEMENTS, ...UI_SVG_ELEMENTS].map((name) => name.toLowerCase()),
);

const LITERAL_TEXT =
  /<!--[\s\S]*?-->|<(pre|code|samp|textarea|flow|chart|data-table)\b([^>]*)>[\s\S]*?<\/\1\s*>/gi;
const START_TAG = /<([a-z][\w-]*)((?:[^"'<>]|"[^"]*"|'[^']*')*)>/gi;
const ATTRIBUTE = /([^\s"'/<=>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const unescape = (text: string) =>
  text
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

/**
 * Names what the page would drop, so the agent can fix it. The page itself decides what is safe:
 * this only reads the markup, and a tag it misses still never reaches the document.
 */
export function uiMarkupProblems(source: string): ReadonlyArray<string> {
  const markup = escapeComparisons(source);
  const problems = new Set<string>();
  const unknown = new Set<string>();
  const check = (source: string) => {
    try {
      compileUiExpression(source);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      problems.add(
        reason.startsWith("Unknown function")
          ? `${reason}. Functions: ${UI_FUNCTIONS.join(", ")}.`
          : `${reason}.`,
      );
    }
  };
  const visible = markup.replace(LITERAL_TEXT, (_, tag?: string, attributes?: string) =>
    tag === undefined ? "" : `<${tag}${attributes ?? ""}>`,
  );
  for (const [, tag = "", attributes = ""] of visible.matchAll(START_TAG)) {
    const name = tag.toLowerCase();
    if (!KNOWN_ELEMENTS.has(name)) {
      if (name === "script" || name === "style") {
        problems.add(
          `<${name}> is not run here: use let, set, each and {expressions}, or pass html for a custom page.`,
        );
      } else unknown.add(`<${name}>`);
      continue;
    }
    for (const [, key = "", double, single] of attributes.matchAll(ATTRIBUTE)) {
      const value = unescape(double ?? single ?? "");
      if (/^on[a-z]+$/i.test(key))
        problems.add(`${key} is not run here: use set="name = expression".`);
      else if (key === "each") {
        const items = UI_EACH.exec(value)?.[3];
        if (items === undefined) problems.add(`each="${value}" must read "item in list".`);
        else check(items);
      } else if (key === "if" || (name === "let" && key === "value")) check(value);
      else if (key === "set") {
        for (const step of splitUiAssignments(value)) {
          const expression = UI_ASSIGNMENT.exec(step)?.[2];
          if (expression === undefined)
            problems.add(`set="${step.trim()}" must read "name = expression".`);
          else check(expression);
        }
      } else if (
        name === "chart" &&
        key === "type" &&
        !(UI_CHART_TYPES as ReadonlyArray<string>).includes(value)
      ) {
        problems.add(`Chart types: ${UI_CHART_TYPES.join(", ")}.`);
      } else if (key === "style" && value.includes("{")) {
        problems.add("style is dropped: show a size that changes with meter, chart or svg.");
      } else if (key === "look" && !(UI_LOOKS as ReadonlyArray<string>).includes(value)) {
        problems.add(`Looks: ${UI_LOOKS.join(", ")}.`);
      } else if (key === "effect" && !(UI_EFFECTS as ReadonlyArray<string>).includes(value)) {
        problems.add(`Effects: ${UI_EFFECTS.join(", ")}.`);
      }
    }
  }
  if (unknown.size > 0) {
    problems.add(
      `Unknown: ${[...unknown].join(" ")}. Kit elements: ${UI_KIT_ELEMENTS.join(", ")}.`,
    );
  }
  return [...problems];
}

/** Drawn by the kit itself, whether or not the markup names them. */
const OWN_ICONS = [
  "table",
  "plus",
  "minus",
  "palette",
  "arrow-left",
  "arrow-right",
  "arrow-up-right",
  "check",
  "trending-down",
];

function usedIcons(markup: string, drawn: ReadonlySet<string>): Record<string, string> {
  const named = Array.from(
    markup.matchAll(/\s(?:icon|name)\s*=\s*["']?([a-z\d-]+)/gi),
    ([, name = ""]) => name,
  );
  return Object.fromEntries(
    [...OWN_ICONS, ...named, ...drawn].flatMap((name) =>
      Object.hasOwn(uiIcons, name) ? [[name, uiIcons[name]!] as const] : [],
    ),
  );
}

/** Escapes the `<` of `{a < b}`, which the browser would otherwise read as the start of a tag. */
function escapeComparisons(markup: string): string {
  if (!/\{[^}]*</.test(markup)) return markup;
  return splitUiTemplate(markup)
    .map((part) => {
      if (typeof part === "string") return part;
      if (!part.source.includes("<")) return `{${part.source}}`;
      try {
        compileUiExpression(unescape(part.source));
        return `{${part.source.replaceAll("<", "&lt;")}}`;
      } catch {
        return `{${part.source}}`;
      }
    })
    .join("");
}

const VOID_ELEMENTS = /^(?:area|br|col|hr|img|input|source|track|wbr)$/i;
const SELF_CLOSED = /<([a-z][\w-]*)((?:[^"'<>]|"[^"]*"|'[^']*')*?)\/>/gi;

/** Kit elements that hold nothing, as writers leave them open like `<input>`. */
const LEFT_OPEN = /<(let|tick|icon|meter)(\s(?:[^"'<>]|"[^"]*"|'[^']*')*)>(?![^<]*<\/\1\s*>)/gi;

/** HTML reads `<let … />` as a tag left open, which would put the rest of the page inside it. */
const closeTags = (markup: string) =>
  markup
    .replace(SELF_CLOSED, (whole, name: string, attributes: string) =>
      VOID_ELEMENTS.test(name) ? whole : `<${name}${attributes}></${name}>`,
    )
    .replace(LEFT_OPEN, "<$1$2></$1>");

const DIAGRAM =
  /<(flow)\b((?:[^"'<>]|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/flow\s*>|<(pre)\b((?:[^"'<>]|"[^"]*"|'[^']*')*\bmermaid\b(?:[^"'<>]|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/pre\s*>/gi;

/** Numbers each diagram in the markup and works out where its parts go. */
async function placeDiagrams(markup: string) {
  const placed: Array<Promise<({ readonly diagram: Diagram } & Partial<PlacedDiagram>) | null>> =
    [];
  const icons = new Set<string>();
  const numbered = markup.replace(
    DIAGRAM,
    (
      whole,
      flow?: string,
      flowAttributes = "",
      flowText = "",
      _pre = "",
      preAttributes = "",
      preText = "",
    ) => {
      const source = unescape(
        (flow === undefined ? preText : flowText).replace(/<\/?code[^>]*>/gi, ""),
      );
      const diagram = parseDiagram(source);
      if (diagram === undefined) return whole;
      for (const { icon } of diagram.kind === "graph" ? diagram.nodes : diagram.actors) {
        if (icon !== undefined) icons.add(icon);
      }
      const at =
        placed.push(
          diagram.kind === "sequence"
            ? Promise.resolve({ diagram })
            : placeDiagram(diagram).then((places) =>
                places === undefined ? null : { diagram, ...places },
              ),
        ) - 1;
      const attributes = (flow === undefined ? preAttributes : flowAttributes).replace(
        /\sclass\s*=\s*(?:"[^"]*"|'[^']*'|\S+)|\sdiagram\s*=\s*(?:"[^"]*"|'[^']*'|\S+)/gi,
        "",
      );
      const text = source.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
      return `<flow${attributes} diagram="${at}">${text}</flow>`;
    },
  );
  return { markup: numbered, diagrams: await Promise.all(placed), icons };
}

/** JSON that cannot close the script element it sits in. */
const inertJson = (value: unknown) => JSON.stringify(value).replaceAll("<", "\\u003c");

/** A page that draws `markup` with the UI kit. The markup stays inert until the kit has filtered it. */
export async function uiDocument(input: {
  readonly markup: string;
  readonly title: string;
  /** For a question form: the app submits it, and these fields also take a typed answer. */
  readonly ask?: { readonly otherAnswers: ReadonlyArray<string> };
}): Promise<string> {
  // Only a template tag could end the inert part, and the kit has no use for one.
  let inert = escapeComparisons(input.markup);
  for (let before = ""; before !== inert;) {
    before = inert;
    inert = inert.replace(/<\/?template/gi, "");
  }
  const { markup, diagrams, icons } = await placeDiagrams(closeTags(inert));
  const escape = (text: string) =>
    text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  const ask =
    input.ask === undefined
      ? ""
      : ` data-ask data-other="${escape(JSON.stringify(input.ask.otherAnswers))}"`;
  return [
    `<!doctype html><html${ask}><head><title>${escape(input.title)}</title><style>${uiFonts}${uiStyle}${uiThemeCss(inert)}</style></head>`,
    `<body><main id="t3-ui"></main><template id="t3-ui-source">${markup}</template>`,
    `<script type="application/json" id="t3-ui-icons">${inertJson(usedIcons(inert, icons))}</script>`,
    `<script type="application/json" id="t3-ui-diagrams">${inertJson(diagrams)}</script>`,
    `<script>${ui}</script></body></html>`,
  ].join("");
}
