/** What a UI kit page may contain. The page drops the rest, and publishing one names it as an error. */

/** Elements the kit draws itself. */
export const UI_KIT_ELEMENTS = [
  "badge",
  "booldeck",
  "callout",
  "card",
  "chart",
  "compare",
  "data-table",
  "flow",
  "grid",
  "hero",
  "icon",
  "let",
  "meter",
  "progress",
  "rank",
  "row",
  "slide",
  "slides",
  "stack",
  "stat",
  "step",
  "steps",
  "tab",
  "tabs",
  "tick",
] as const;

export const UI_HTML_ELEMENTS = [
  "a",
  "abbr",
  "article",
  "aside",
  "b",
  "blockquote",
  "br",
  "button",
  "caption",
  "cite",
  "code",
  "dd",
  "del",
  "details",
  "div",
  "dl",
  "dt",
  "em",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "i",
  "img",
  "input",
  "ins",
  "kbd",
  "label",
  "legend",
  "li",
  "main",
  "mark",
  "nav",
  "ol",
  "optgroup",
  "option",
  "output",
  "p",
  "pre",
  "q",
  "s",
  "samp",
  "section",
  "select",
  "small",
  "span",
  "strong",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "textarea",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "tt",
  "u",
  "ul",
  "var",
] as const;

export const UI_SVG_ELEMENTS = [
  "animate",
  "animateMotion",
  "animateTransform",
  "circle",
  "clipPath",
  "defs",
  "desc",
  "ellipse",
  "g",
  "line",
  "linearGradient",
  "marker",
  "mask",
  "mpath",
  "path",
  "pattern",
  "polygon",
  "polyline",
  "radialGradient",
  "rect",
  "stop",
  "svg",
  "symbol",
  "text",
  "textPath",
  "title",
  "tspan",
  "use",
] as const;

/** Attributes copied to the page. Layout, color and spacing come from the kit, never from these. */
export const UI_ATTRIBUTES: ReadonlySet<string> = new Set([
  "alt",
  "aria-describedby",
  "aria-hidden",
  "aria-label",
  "autocomplete",
  "checked",
  "colspan",
  "datetime",
  "dir",
  "disabled",
  "for",
  "height",
  "href",
  "id",
  "inputmode",
  "label",
  "lang",
  "max",
  "maxlength",
  "min",
  "minlength",
  "multiple",
  "name",
  "open",
  "pattern",
  "placeholder",
  "readonly",
  "required",
  "role",
  "rows",
  "rowspan",
  "scope",
  "selected",
  "size",
  "span",
  "src",
  "start",
  "step",
  "title",
  "type",
  "value",
  "width",
]);

export const UI_CHART_TYPES = ["bar", "stack", "line", "area", "donut"] as const;
/** How a page is drawn. The reader can change it on any page. */
export const UI_LOOKS = ["clear", "glass", "blocks", "night"] as const;
/** The color sets a reader can put on any page; an agent can name any set in themes.ts. */
export const UI_COLOR_CHOICES = ["ocean", "forest", "sunset", "aurora", "candy", "mono"] as const;

/** How `tabs` and `slides` change from one panel to the next. */
export const UI_EFFECTS = ["slide", "rise", "zoom", "flip", "fade"] as const;

/** `item in list` or `item, index in list`. */
export const UI_EACH = /^\s*([A-Za-z_]\w*)(?:\s*,\s*([A-Za-z_]\w*))?\s+in\s+([\s\S]+)$/;
/** One assignment of a `set` attribute. */
export const UI_ASSIGNMENT = /^\s*([A-Za-z_]\w*)\s*=(?!=)\s*([\s\S]+)$/;

/** Splits `a=1; b='x;y'` at the semicolons outside quotes. */
export function splitUiAssignments(source: string): ReadonlyArray<string> {
  return (source.match(/(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^;"'])+/g) ?? []).filter(
    (part) => part.trim() !== "",
  );
}

/** Reads CSV rows: a header, then values, with quotes around cells that hold a comma. */
export function readUiCsv(source: string): ReadonlyArray<ReadonlyArray<string>> {
  return source
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) =>
      Array.from(line.matchAll(/(?:^|,)(?:\s*"((?:[^"]|"")*)"\s*|([^,]*))/g), (cell) =>
        (cell[1]?.replaceAll('""', '"') ?? cell[2] ?? "").trim(),
      ),
    );
}
