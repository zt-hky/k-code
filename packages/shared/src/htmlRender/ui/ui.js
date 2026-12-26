import { UI_HOST_METHOD, UI_SEND_METHOD, UI_STATE_METHOD, UI_STYLE_METHOD } from "../protocol.ts";
import { makeChart, sparkline, svg } from "./chart.js";
import {
  readUiCsv,
  splitUiAssignments,
  UI_ASSIGNMENT,
  UI_ATTRIBUTES,
  UI_EACH,
  UI_HTML_ELEMENTS,
  UI_KIT_ELEMENTS,
  UI_SVG_ELEMENTS,
} from "./elements.ts";
import { compileUiExpression, splitUiTemplate, uiText } from "./expression.ts";
import { drawGraph, drawSequence } from "./drawDiagram.js";
import { askForStyle, chooseStyle, makeLookMenu } from "./look.js";
import {
  appear,
  drawChart,
  onEnter,
  release,
  rise,
  roll,
  runWhileSeen,
  settle,
  swap,
  toss,
} from "./motion.js";

// Builds the page from inert markup. Only listed elements and attributes are copied and the markup's
// expressions run in the kit's own evaluator, so a page an agent wrote never runs agent code. That is
// what lets the host trust a click that sends a message.
const HTML = new Set(UI_HTML_ELEMENTS);
const KIT = new Set(UI_KIT_ELEMENTS);
const VECTOR = new Set(UI_SVG_ELEMENTS);
const LITERAL = new Set(["code", "pre", "samp", "kbd", "textarea"]);
const MAX_ITEMS = 500;

const root = document.getElementById("t3-ui");
const source = document.getElementById("t3-ui-source").content;
const asking = document.documentElement.hasAttribute("data-ask");
const icons = JSON.parse(document.getElementById("t3-ui-icons").textContent);
const diagrams = JSON.parse(document.getElementById("t3-ui-diagrams").textContent);
const otherNames = JSON.parse(document.documentElement.dataset.other ?? "[]");

const state = new Map();
const other = new Map();
const computed = [];
const declared = new Set();
const assigned = new Set();
const groups = new Map();
const block = { updates: [] };
const host = { canSend: false, sent: false };
let ids = 0;

const warn = (text) => console.warn(`[ui] ${text}`);
const make = (tag, className, ...children) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
};
const attr = (element, name) => element.getAttribute(name) ?? undefined;
/** Icons are decoration, so one the kit does not have is left out. */
function icon(name) {
  if (name === undefined || !Object.hasOwn(icons, name)) return null;
  const drawing = svg("svg", { viewBox: "0 0 24 24", class: "ui-icon", "aria-hidden": "true" });
  drawing.innerHTML = icons[name];
  return drawing;
}
/** `%` sits against its number; a word such as `ms` keeps a space. */
const unitOf = (element) => (attr(element, "unit") ?? "").replace(/^(?=\p{L})/u, " ");

function post(method, params) {
  const message = { jsonrpc: "2.0", method, params };
  if (window.parent !== window) window.parent.postMessage(message, "*");
  else window.ReactNativeWebView?.postMessage(JSON.stringify(message));
}

function lookupIn(scope) {
  return (name) => {
    for (let at = scope; at; at = at.parent) if (at.names.has(name)) return at.names.get(name);
    return state.get(name);
  };
}

function isKnown(name, scope) {
  for (let at = scope; at; at = at.parent) if (at.names.has(name)) return true;
  return declared.has(name);
}

/** An expression over names the page has, or undefined so the text stays as written. */
function compile(text, scope, strict) {
  try {
    const expression = compileUiExpression(text);
    const unknown = [...expression.names].find((name) => !isKnown(name, scope));
    if (unknown === undefined) {
      const lookup = lookupIn(scope);
      return () => {
        try {
          return expression.evaluate(lookup);
        } catch (error) {
          warn(`${text}: ${error.message}`);
        }
      };
    }
    if (strict) warn(`Nothing on the page is named "${unknown}" in ${text}`);
  } catch (error) {
    if (strict) warn(error.message);
  }
}

/** Calls `apply` with the text now, and again whenever a value in it changes. */
function bind(text, scope, into, apply) {
  const parts = text.includes("{")
    ? splitUiTemplate(text).map((part) =>
        typeof part === "string" ? part : (compile(part.source, scope) ?? `{${part.source}}`),
      )
    : [text];
  if (parts.every((part) => typeof part === "string")) return apply(parts.join(""));
  let last;
  into.updates.push(() => {
    const next = parts.map((part) => (typeof part === "string" ? part : uiText(part()))).join("");
    if (next !== last) apply((last = next));
  });
}

function bindAttribute(element, name, value, scope, into) {
  bind(value, scope, into, (text) => {
    if (name === "href" && !/^(?:https?:|mailto:|#)/i.test(text)) return;
    if (name === "src" && !/^(?:https?:|blob:|data:image\/)/i.test(text)) return;
    // A state such as disabled="{seats > 9}" is an expression, and any text would turn it on.
    if (
      /^(?:checked|disabled|open|readonly|required|selected)$/.test(name) &&
      value.includes("{")
    ) {
      element.toggleAttribute(name, text !== "" && text !== "false" && text !== "0");
    } else element.setAttribute(name, text);
  });
}

function children(from, to, scope, into) {
  for (const child of from.childNodes) {
    const built = build(child, scope, into);
    if (built) to.append(built);
  }
  return to;
}

function buildEach(element, scope, into) {
  const [, name, index, items] = UI_EACH.exec(attr(element, "each")) ?? [];
  const values = items && compile(items, scope, true);
  if (!values) return null;
  const anchor = document.createComment("");
  const template = element.cloneNode(true);
  template.removeAttribute("each");
  const shown = [];
  into.updates.push(() => {
    const next = values();
    const entries = Array.isArray(next) ? next.slice(0, MAX_ITEMS) : [];
    while (shown.length > entries.length) shown.pop().node?.remove();
    entries.forEach((entry, at) => {
      const names = new Map([[name, entry], ...(index ? [[index, at]] : [])]);
      if (shown[at]) {
        for (const [key, value] of names) shown[at].names.set(key, value);
      } else {
        const item = { names, updates: [] };
        item.node = build(template, { names, parent: scope }, item);
        if (item.node) {
          anchor.before(item.node);
          appear(item.node);
        }
        shown.push(item);
      }
      for (const update of shown[at].updates) update();
    });
  });
  return anchor;
}

const parts = {
  let(element, scope) {
    const name = attr(element, "name");
    const value = compile(attr(element, "value") ?? element.textContent, scope, true);
    if (!name || !value) return null;
    // A value that something sets is only a starting value.
    if (assigned.has(name) || groups.has(name)) state.set(name, value());
    else {
      computed.push([name, value]);
      state.set(name, value());
    }
    return null;
  },
  card(element, scope, into) {
    const card = make("div", "ui-card ui-panel");
    addTitle(element, card, "ui-title", scope, into);
    return children(element, card, scope, into);
  },
  stat(element, scope, into) {
    const stat = make("div", "ui-stat ui-panel");
    for (const part of ["label", "value", "delta", "note"]) {
      const text = attr(element, part);
      if (text === undefined) continue;
      const line = make("div", `ui-stat-${part}`);
      bind(text, scope, into, (shown) => {
        line.textContent = shown;
        if (part === "value") {
          line.style.setProperty("--length", shown.length);
          line.dispatchEvent(new Event("figure"));
        }
        if (part !== "delta") return;
        const down = /^\s*[-−]/.test(shown);
        line.dataset.way = down ? "down" : "up";
        line.prepend(icon(down ? "trending-down" : "arrow-up-right"));
      });
      if (part === "value") rolling(line);
      stat.append(line);
    }
    const drawing = icon(attr(element, "icon"));
    if (drawing) stat.prepend(make("span", "ui-chip", drawing));
    if (element.hasAttribute("trend")) {
      const plot = make("div", "ui-stat-trend");
      bind(attr(element, "trend"), scope, into, (text) => {
        const values = text
          .split(/[\s,]+/)
          .filter(Boolean)
          .map(Number);
        plot.replaceChildren(
          ...(values.length > 1 && values.every(Number.isFinite) ? [sparkline(values)] : []),
        );
      });
      onEnter(plot, drawChart(plot));
      stat.append(plot);
    }
    return children(element, stat, scope, into);
  },
  step(element, scope, into) {
    const step = make("li", "ui-step");
    // Bare `done` is always on; `done="at > 1"` follows the page.
    const marks = ["done", "active"].flatMap((mark) => {
      if (!element.hasAttribute(mark)) return [];
      const test = attr(element, mark) && compile(attr(element, mark), scope, true);
      return [[mark, test || (() => true)]];
    });
    into.updates.push(() => {
      step.dataset.state = marks.find(([, test]) => test())?.[0] ?? "";
    });
    const drawing = icon(attr(element, "icon"));
    if (drawing) step.append(make("span", "ui-step-mark", drawing));
    addTitle(element, step, "ui-title", scope, into);
    return children(element, step, scope, into);
  },
  icon: (element) => icon(attr(element, "name")),
  hero(element, scope, into) {
    const hero = make("header", "ui-hero ui-panel");
    const drawing = icon(attr(element, "icon"));
    if (drawing) hero.append(make("span", "ui-chip", drawing));
    for (const [part, tag] of [
      ["label", "div"],
      ["title", "h1"],
    ]) {
      const text = attr(element, part);
      if (text === undefined) continue;
      const line = make(tag, `ui-hero-${part}`);
      bind(text, scope, into, (shown) => (line.textContent = shown));
      hero.append(line);
    }
    if (element.hasAttribute("value")) {
      const value = make("span", "ui-hero-value");
      const unit = make("span", "ui-hero-unit");
      hero.append(make("div", "ui-hero-figure", value, unit));
      bind(attr(element, "value"), scope, into, (text) => {
        value.textContent = text;
        value.style.setProperty("--length", text.length);
        value.dispatchEvent(new Event("figure"));
      });
      bind(attr(element, "unit") ?? "", scope, into, (text) => (unit.textContent = text));
      rolling(value);
    }
    const text = children(element, make("p"), scope, into);
    const isBare = [...text.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && node.data.trim() !== "",
    );
    hero.append(...(isBare ? [text] : text.childNodes));
    return hero;
  },
  callout(element, scope, into) {
    const body = children(element, make("div", "ui-callout-body"), scope, into);
    return make("div", "ui-callout ui-panel", icon(attr(element, "icon")) ?? "", body);
  },
  rank(element, scope, into) {
    const name = attr(element, "name") ?? `rank-${++ids}`;
    const list = make("ol", "ui-rank");
    const rows = new Map();
    for (const item of element.children) {
      const row = children(item, make("li"), scope, into);
      row.tabIndex = 0;
      const value = attr(item, "value") ?? words(item);
      rows.set(value, row);
      reorder(row, list, () => change(name, [...rows.keys()].sort(byPlace)));
      list.append(row);
    }
    const places = () => [...list.children];
    const byPlace = (left, right) =>
      places().indexOf(rows.get(left)) - places().indexOf(rows.get(right));
    declared.add(name);
    list.dataset.rank = name;
    if (!state.has(name)) state.set(name, [...rows.keys()]);
    into.updates.push(() => {
      const order = state.get(name);
      if (!Array.isArray(order)) return;
      order.forEach((value, at) => {
        const row = rows.get(value);
        if (row && list.children[at] !== row) list.insertBefore(row, list.children[at] ?? null);
      });
    });
    return list;
  },
  compare(element, scope, into) {
    const view = children(element, make("div", "ui-compare"), scope, into);
    const slider = make("input");
    slider.type = "range";
    slider.step = "any";
    slider.setAttribute("aria-label", attr(element, "label") ?? "Compare");
    slider.addEventListener("input", (event) => {
      event.stopPropagation();
      view.style.setProperty("--at", String(slider.value / 100));
    });
    view.replaceChildren(...[...view.children].slice(0, 2), slider);
    return view;
  },
  slide: (element, scope, into) => {
    const slide = make("section", "ui-slide");
    addTitle(element, slide, "ui-title", scope, into);
    return children(element, slide, scope, into);
  },
  slides(element, scope, into) {
    const name = attr(element, "name") ?? `slides-${++ids}`;
    const slides = [...element.children].filter((child) => child.localName === "slide");
    if (slides.length === 0) return null;
    declared.add(name);
    if (!state.has(name)) state.set(name, 1);
    const at = () => Math.min(slides.length, Math.max(1, Math.round(Number(state.get(name))) || 1));
    const bar = make("div", "ui-progress");
    const stage = make("div", "ui-stage");
    const title = (index) => attr(slides[index], "title") ?? `${index + 1} / ${slides.length}`;
    const panels = slides.map((slide, index) => {
      const mark = make("button");
      mark.type = "button";
      mark.setAttribute("aria-label", title(index));
      mark.addEventListener("click", () => change(name, index + 1));
      bar.append(mark);
      const panel = build(slide, scope, into);
      panel.hidden = true;
      stage.append(panel);
      return panel;
    });
    // Named by the slide they lead to, which needs no words of the kit's own in any language.
    const turn = (step, glyph) => {
      const text = make("span");
      const button = make("button", "", ...(step < 0 ? [icon(glyph), text] : [text, icon(glyph)]));
      button.type = "button";
      button.dataset.kind = step < 0 ? "ghost" : "primary";
      button.addEventListener("click", () => change(name, at() + step));
      into.updates.push(() => {
        const next = at() - 1 + step;
        button.classList.toggle("ui-off", next < 0 || next >= slides.length);
        text.textContent = title(Math.min(slides.length - 1, Math.max(0, next)));
      });
      return button;
    };
    const view = make(
      "div",
      "ui-slides ui-panel",
      bar,
      stage,
      make("div", "ui-turns", turn(-1, "arrow-left"), turn(1, "arrow-right")),
    );
    let current = 0;
    into.updates.push(() => {
      const next = at();
      if (next === current) return;
      swap(panels[current - 1], panels[next - 1], attr(element, "effect"), next > current ? 1 : -1);
      [...bar.children].forEach((mark, index) => {
        mark.dataset.state = index + 1 < next ? "done" : index + 1 === next ? "active" : "";
        mark.setAttribute("aria-current", index + 1 === next ? "step" : "false");
      });
      current = next;
    });
    swipe(stage, (step) => {
      const next = at() + step;
      if (next >= 1 && next <= slides.length) change(name, next);
    });
    return view;
  },
  /** Runs `set` over and over, for simulations and games, while `if` holds and the page is seen. */
  tick(element, scope, into) {
    const steps = assignments(element, scope);
    const when = element.hasAttribute("if") && compile(attr(element, "if"), scope, true);
    let every = 500;
    let timer;
    const beat = () => {
      timer = undefined;
      if (when && !when()) return;
      if (!document.hidden && root.hasAttribute("data-live")) {
        for (const [name, run] of steps) state.set(name, run());
        changed();
      }
      timer ??= setTimeout(beat, every);
    };
    bind(attr(element, "every") ?? "500", scope, into, (text) => {
      every = Math.max(40, Number(text) || 500);
      // Drawings glide from one beat to the next instead of jumping.
      root.style.setProperty("--beat", `${Math.min(every, 400)}ms`);
    });
    into.updates.push(() => {
      if (!when || when()) timer ??= setTimeout(beat, every);
    });
    runWhileSeen(root);
    return null;
  },
  steps: (element, scope, into) => children(element, make("ol", "ui-steps"), scope, into),
  tab: (element, scope, into) => children(element, make("div", "ui-tab"), scope, into),
  tabs(element, scope, into) {
    const name = attr(element, "name") ?? `tabs-${++ids}`;
    const tabs = [...element.children].filter((child) => child.localName === "tab");
    const title = (tab, at) => attr(tab, "label") ?? attr(tab, "title") ?? String(at + 1);
    const thumb = make("i", "ui-thumb");
    const bar = make("div", "ui-tablist", thumb);
    bar.setAttribute("role", "tablist");
    const stage = make("div", "ui-stage");
    const view = make("div", "ui-tabs", bar, stage);
    const panels = [];
    let current = -1;
    declared.add(name);
    if (!state.has(name) && tabs.length > 0) state.set(name, title(tabs[0], 0));
    const buttons = tabs.map((tab, at) => {
      const id = `ui-tab-${++ids}`;
      const button = make("button", "", icon(attr(tab, "icon")) ?? "", title(tab, at));
      button.type = "button";
      button.id = id;
      button.setAttribute("role", "tab");
      button.addEventListener("click", () => change(name, title(tab, at)));
      const panel = build(tab, scope, into);
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", id);
      bar.append(button);
      stage.append(panel);
      panels.push(panel);
      panel.hidden = true;
      return button;
    });
    const place = () => {
      const button = buttons[current];
      if (!button) return;
      thumb.style.width = `${button.offsetWidth}px`;
      thumb.style.translate = `${button.offsetLeft}px`;
    };
    into.updates.push(() => {
      const next = tabs.findIndex((tab, at) => state.get(name) === title(tab, at));
      if (next === current) return;
      buttons.forEach((button, at) => {
        button.setAttribute("aria-selected", String(at === next));
        button.tabIndex = at === Math.max(0, next) ? 0 : -1;
      });
      if (next < 0) panels[current].hidden = true;
      else swap(panels[current], panels[next], attr(element, "effect"), next > current ? 1 : -1);
      current = next;
      place();
    });
    new ResizeObserver(place).observe(bar);
    bar.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = buttons.at((buttons.indexOf(event.target) + step) % buttons.length);
      next.focus();
      next.click();
    });
    return view;
  },
  meter(element, scope, into) {
    const round = attr(element, "kind") === "ring";
    const fill = round
      ? svg("circle", { cx: 40, cy: 40, r: 34, pathLength: 100, class: "ui-ring-fill" })
      : make("i");
    const label = make("span");
    const amount = make("span");
    const bar = round
      ? svg(
          "svg",
          { viewBox: "0 0 80 80" },
          svg("circle", { cx: 40, cy: 40, r: 34, class: "ui-ring-back" }),
          fill,
        )
      : make("div", "ui-meter-bar", fill);
    const meter = round
      ? make("div", "ui-ring", make("div", "ui-ring-dial", bar, amount), label)
      : make("div", "ui-meter", make("div", "ui-meter-text", label, amount), bar);
    bar.setAttribute("role", "meter");
    let max = 100;
    let value = 0;
    const draw = () => {
      const share = Math.min(1, Math.max(0, max > 0 ? value / max : 0));
      meter.style.setProperty("--share", String(share));
      bar.setAttribute("aria-valuenow", String(value));
      bar.setAttribute("aria-valuemax", String(max));
      if (!element.hasAttribute("text")) amount.textContent = `${Math.round(share * 100)}%`;
    };
    bind(attr(element, "max") ?? "100", scope, into, (text) => ((max = Number(text)), draw()));
    bind(attr(element, "value") ?? "0", scope, into, (text) => ((value = Number(text)), draw()));
    bind(attr(element, "label") ?? element.textContent, scope, into, (text) => {
      label.textContent = text;
      bar.setAttribute("aria-label", text);
    });
    if (element.hasAttribute("text"))
      bind(attr(element, "text"), scope, into, (text) => (amount.textContent = text));
    onEnter(meter, () => {
      // From empty, so the transition carries it to its value.
      meter.classList.add("ui-empty");
      void meter.offsetWidth;
      meter.classList.remove("ui-empty");
    });
    return meter;
  },
  progress: (element, scope, into) => parts.meter(element, scope, into),
  "data-table"(element, scope, into) {
    const table = make("table");
    let rows = [];
    let sort;
    const draw = () => {
      const [head = [], ...body] = rows;
      const heading = make("tr");
      head.forEach((name, column) => {
        const button = make("button", "", name);
        button.type = "button";
        button.addEventListener("click", () => {
          sort = { column, down: sort?.column === column && !sort.down };
          draw();
        });
        const cell = make("th", "", button);
        if (sort?.column === column)
          cell.setAttribute("aria-sort", sort.down ? "descending" : "ascending");
        heading.append(cell);
      });
      const numeric = head.map(
        (_, column) =>
          body.some((row) => row[column]) &&
          body.every((row) => /^(?:[-+$€£¥₫]*[\d.,\s]+\s?[%\w₫]{0,3})?$/.test(row[column] ?? "")),
      );
      const ordered = sort
        ? [...body].sort(
            (left, right) =>
              (sort.down ? -1 : 1) *
              (left[sort.column] ?? "").localeCompare(right[sort.column] ?? "", undefined, {
                numeric: true,
              }),
          )
        : body;
      const lines = ordered.map((row) =>
        make(
          "tr",
          "",
          ...head.map((_, column) =>
            make("td", numeric[column] ? "ui-number" : "", row[column] ?? ""),
          ),
        ),
      );
      heading.childNodes.forEach((cell, column) =>
        cell.classList.toggle("ui-number", numeric[column] && body.length > 0),
      );
      table.replaceChildren(make("thead", "", heading), make("tbody", "", ...lines));
    };
    bind(element.textContent, scope, into, (text) => {
      rows = readUiCsv(text);
      draw();
    });
    return make("div", "ui-scroll ui-sheet", table);
  },
  chart(element, scope, into) {
    const chart = makeChart();
    const type = attr(element, "type") ?? "bar";
    const unit = unitOf(element);
    const loop = UI_EACH.exec(attr(element, "each") ?? "");
    if (loop) {
      const [, name, index, items] = loop;
      const names = new Map([[name, undefined], ...(index ? [[index, 0]] : [])]);
      const inner = { names, parent: scope };
      const values = compile(items, scope, true);
      const x = compile(attr(element, "x") ?? name, inner, true);
      const lines = splitUiAssignments(attr(element, "y") ?? name).map((line) =>
        compile(line, inner, true),
      );
      const titles = (attr(element, "label") ?? "").split(";").map((title) => title.trim());
      if (!values || !x || lines.includes(undefined)) return null;
      into.updates.push(() => {
        const entries = values();
        const labels = [];
        const series = lines.map((_, at) => ({ name: titles[at] || `${at + 1}`, values: [] }));
        (Array.isArray(entries) ? entries : []).slice(0, MAX_ITEMS).forEach((entry, at) => {
          names.set(name, entry);
          if (index) names.set(index, at);
          labels.push(uiText(x()));
          lines.forEach((line, position) => series[position].values.push(Number(line())));
        });
        chart.set({ type, unit, labels, series });
      });
      return chart.host;
    }
    bind(element.textContent, scope, into, (text) => {
      const [head = [], ...rows] = readUiCsv(text);
      chart.set({
        type,
        unit,
        labels: rows.map((row) => row[0]),
        series: head.slice(1).map((name, at) => ({
          name,
          values: rows.map((row) =>
            Number((row[at + 1] ?? "").replace(/[^\d.eE+-]/g, "") || Number.NaN),
          ),
        })),
      });
    });
    return chart.host;
  },
  flow(element) {
    const text = element.textContent;
    // The server placed the diagrams, in the order they appear.
    const placed = element.hasAttribute("diagram") && diagrams[Number(attr(element, "diagram"))];
    if (!placed) return make("pre", "", text.trim());
    const live = element.hasAttribute("live");
    if (placed.diagram.kind === "sequence")
      return drawSequence(placed.diagram, { icon, live }).host;
    const name = attr(element, "name");
    const drawn = drawGraph(placed, {
      icon,
      live,
      pick: name && ((box, id) => press(box, () => change(name, id))),
    });
    if (name) block.updates.push(() => drawn.mark(state.get(name)));
    return drawn.host;
  },
  booldeck(element, scope, into) {
    const deck = make("div", "ui-deck");
    for (const card of element.children) {
      const name = attr(card, "name");
      if (card.localName !== "card" || !name) continue;
      const answers = [
        [true, attr(element, "yes") ?? "Yes"],
        [false, attr(element, "no") ?? "No"],
      ].map(([value, label]) => {
        const button = make("button", "", label);
        button.type = "button";
        // Pressing the chosen answer again skips the card.
        button.addEventListener("click", () =>
          change(name, state.get(name) === value ? undefined : value),
        );
        into.updates.push(() =>
          button.setAttribute("aria-pressed", String(state.get(name) === value)),
        );
        return button;
      });
      const view = children(card, make("div", "ui-card ui-panel"), scope, into);
      swipe(view, (step) => {
        change(name, step < 0);
        toss(view, -step);
      });
      const [yes, no] = answers.map((button) => button.textContent);
      Object.assign(view.dataset, { card: name, yes, no });
      view.append(make("div", "ui-choice", ...answers));
      deck.append(view);
    }
    return deck;
  },
};

function addTitle(element, view, className, scope, into) {
  const title = attr(element, "title");
  if (title === undefined) return;
  const text = make("span");
  bind(title, scope, into, (shown) => (text.textContent = shown));
  // A step shows its icon in place of its number.
  const drawing = element.localName === "step" ? null : icon(attr(element, "icon"));
  view.append(make("div", className, ...(drawing ? [make("span", "ui-chip", drawing)] : []), text));
}

/** Rolls a figure in, and again when it changes other than by a slider being dragged. */
function rolling(line) {
  onEnter(line, (delay) => {
    roll(line)(delay);
    let last = 0;
    line.addEventListener("figure", ({ timeStamp }) => {
      // A running simulation changes too often for each figure to roll in.
      if (!dragging && timeStamp - last > 1500) roll(line)(0);
      last = timeStamp;
    });
  });
}

/** Moves a row by dragging it, or with the arrow keys. The other rows make way as it passes. */
function reorder(row, list, done) {
  const shift = (step) => {
    const other = step < 0 ? row.previousElementSibling : row.nextElementSibling;
    if (!other) return false;
    const [from, to] = [row.offsetTop, other.offsetTop];
    // The other row moves around this one: moving the held row would let go of the pointer.
    if (step < 0) row.after(other);
    else row.before(other);
    release(other, `translateY(${to - other.offsetTop}px)`);
    return from - row.offsetTop;
  };
  row.addEventListener("keydown", (event) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!step || event.target !== row) return;
    event.preventDefault();
    const moved = shift(step);
    if (moved === false) return;
    release(row, `translateY(${moved}px)`);
    row.focus();
    done();
  });
  row.addEventListener("pointerdown", (down) => {
    if (down.button !== 0 || !down.isPrimary) return;
    let start = down.clientY;
    row.setPointerCapture(down.pointerId);
    row.classList.add("ui-held");
    const move = ({ clientY }) => {
      let by = clientY - start;
      for (const step of [-1, 1]) {
        const other = step < 0 ? row.previousElementSibling : row.nextElementSibling;
        if (!other || by * step < other.offsetHeight * 0.6) continue;
        const moved = shift(step);
        start -= moved;
        by += moved;
      }
      row.style.transform = `translateY(${by}px) scale(1.02)`;
    };
    const drop = () => {
      row.removeEventListener("pointermove", move);
      row.classList.remove("ui-held");
      const from = row.style.transform;
      row.style.transform = "";
      if (from) release(row, from);
      done();
    };
    row.addEventListener("pointermove", move);
    row.addEventListener("lostpointercapture", drop, { once: true });
  });
}

/** Calls `turn` with the way a finger moved across, leaving scrolling and sliders alone. */
function swipe(stage, turn) {
  let start;
  stage.addEventListener(
    "touchstart",
    ({ touches, target }) => {
      start =
        touches.length === 1 &&
        !target.closest("input,.ui-scroll,.ui-chart,.ui-diagram,[role=button]")
          ? [touches[0].clientX, touches[0].clientY]
          : undefined;
    },
    { passive: true },
  );
  stage.addEventListener("touchend", ({ changedTouches: [touch] }) => {
    if (!start) return;
    const [x, y] = [touch.clientX - start[0], touch.clientY - start[1]];
    if (Math.abs(x) > 48 && Math.abs(x) > Math.abs(y) * 1.5) turn(x < 0 ? 1 : -1);
    start = undefined;
  });
}

function press(element, action) {
  element.addEventListener("click", (event) => {
    if (event.isTrusted && !event.target.closest("a[href],input,select,textarea,label")) action();
  });
  element.addEventListener("keydown", (event) => {
    if (!event.isTrusted || event.target !== element || !/^(?:Enter| )$/.test(event.key)) return;
    event.preventDefault();
    action();
  });
}

const assignments = (element, scope) =>
  splitUiAssignments(attr(element, "set") ?? "").flatMap((step) => {
    const [, name, value] = UI_ASSIGNMENT.exec(step) ?? [];
    const run = value && compile(value, scope, true);
    return run ? [[name, run]] : [];
  });

/** What `set`, `send` and `copy` do when the element is pressed. */
function actions(element, built, scope, into) {
  const steps = assignments(element, scope);
  const texts = {};
  for (const name of ["send", "copy"]) {
    if (element.hasAttribute(name))
      bind(attr(element, name), scope, into, (text) => (texts[name] = text));
  }
  if (
    steps.length === 0 &&
    !("send" in texts) &&
    !element.hasAttribute("send") &&
    !element.hasAttribute("copy")
  )
    return;
  if (element.hasAttribute("send")) built.dataset.send = "";
  if (built.localName !== "button") {
    built.setAttribute("role", "button");
    built.tabIndex = 0;
    built.classList.add("ui-press");
  } else built.type = "button";
  const act = () => {
    for (const [name, run] of steps) state.set(name, run());
    if (steps.length > 0) changed();
    if (texts.copy !== undefined) void copy(built, texts.copy);
    if (texts.send !== undefined) send(texts.send);
  };
  // Keys work once the reader is in the page, as a frame hears none before that.
  const key = attr(element, "key");
  if (key) {
    document.addEventListener("keydown", (event) => {
      if (
        !event.isTrusted ||
        event.key.toLowerCase() !== (key === "Space" ? " " : key).toLowerCase()
      )
        return;
      if (
        event.target.closest("input,select,textarea") ||
        built.disabled ||
        built.closest("[hidden]")
      )
        return;
      event.preventDefault();
      act();
    });
  }
  if (element.hasAttribute("hold")) hold(built, act);
  else press(built, act);
}

const HOLD_MS = 900;
/** Acts only when kept pressed until the button has filled. */
function hold(button, action) {
  const fill = make("span", "ui-hold", button.textContent);
  fill.setAttribute("aria-hidden", "true");
  button.append(fill);
  let timer;
  const stop = () => {
    clearTimeout(timer);
    button.classList.remove("ui-holding");
  };
  const start = (event) => {
    if (!event.isTrusted || button.disabled) return;
    stop();
    button.classList.add("ui-holding");
    timer = setTimeout(() => {
      stop();
      navigator.vibrate?.(12);
      action();
    }, HOLD_MS);
  };
  button.addEventListener("pointerdown", start);
  button.addEventListener("keydown", (event) => {
    if (!event.repeat && /^(?:Enter| )$/.test(event.key)) start(event);
  });
  for (const end of ["pointerup", "pointerleave", "pointercancel", "keyup", "blur"])
    button.addEventListener(end, stop);
}

async function copy(button, text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // A sandboxed frame may not reach the clipboard API, but a click can still copy a selection.
    const area = make("textarea", "ui-offscreen");
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  button.dataset.done = "";
  setTimeout(() => delete button.dataset.done, 1500);
}

function build(node, scope, into) {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = document.createTextNode("");
    bind(node.data, scope, into, (value) => (text.data = value));
    return text;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const tag = node.localName;
  const vector = node.namespaceURI === "http://www.w3.org/2000/svg";
  if (tag !== "chart" && node.hasAttribute("each")) return buildEach(node, scope, into);
  let built;
  if (vector) {
    if (!VECTOR.has(tag)) return null;
    built = document.createElementNS(node.namespaceURI, tag);
    for (const { name, value } of node.attributes) {
      if (/^(?:on|style$|class$|if$|set$|send$|copy$)/i.test(name)) continue;
      if (/href$/i.test(name) && !value.startsWith("#")) continue;
      if (tag.startsWith("animate") && name === "attributeName" && /href/i.test(value)) continue;
      bind(value, scope, into, (text) => built.setAttribute(name, text));
    }
    children(node, built, scope, into);
    if (tag === "svg") built.classList.add("ui-drawing");
  } else if (KIT.has(tag)) {
    built =
      tag in parts
        ? parts[tag](node, scope, into)
        : children(node, make(tag === "badge" ? "span" : "div", `ui-${tag}`), scope, into);
  } else if (
    tag === "pre" &&
    /\bmermaid\b/.test(node.className + (node.firstElementChild?.className ?? ""))
  ) {
    built = parts.flow(node);
  } else if (HTML.has(tag)) {
    built = document.createElement(tag);
    for (const { name, value } of node.attributes) {
      if (UI_ATTRIBUTES.has(name)) bindAttribute(built, name, value, scope, into);
    }
    if (LITERAL.has(tag)) {
      built.textContent = node.textContent;
      if (tag === "pre" && attr(node, "lang") === "diff") colorDiff(built);
    } else children(node, built, scope, into);
    if (tag === "button" || tag === "h2" || tag === "h3") {
      const drawing = icon(attr(node, "icon"));
      if (drawing) built.prepend(drawing);
    }
    if (tag === "input" || tag === "select" || tag === "textarea") built = control(built, node);
    if (tag === "table") built = make("div", "ui-scroll ui-sheet", built);
  } else {
    warn(`<${tag}> is not available`);
    return children(node, document.createDocumentFragment(), scope, into);
  }
  if (!built) return null;
  if (tag === "badge" && node.hasAttribute("icon")) {
    const drawing = icon(attr(node, "icon"));
    if (drawing) built.prepend(drawing);
  }
  if (built.dataset) {
    for (const name of ["tone", "kind", "cols", "gap", "align", "span", "theme"]) {
      const value = attr(node, name);
      if (value === undefined) continue;
      bind(value, scope, into, (text) => {
        if (/^[\w-]+$/.test(text)) built.dataset[name] = text;
        else delete built.dataset[name];
      });
    }
  }
  const shown = node.hasAttribute("if") && compile(attr(node, "if"), scope, true);
  if (shown) {
    into.updates.push(() => {
      const hide = !shown();
      const was = built.hasAttribute("hidden");
      built.toggleAttribute("hidden", hide);
      if (was && !hide) appear(built);
    });
  }
  actions(node, built, scope, into);
  return built;
}

function colorDiff(pre) {
  pre.replaceChildren(
    ...pre.textContent
      .replace(/^\n|\n$/g, "")
      .split("\n")
      .map((line) =>
        make(
          "span",
          /^\+/.test(line) ? "ui-added" : /^-/.test(line) ? "ui-removed" : "",
          `${line}\n`,
        ),
      ),
  );
}

function control(input, from) {
  const name = input.name;
  const type = input.localName === "input" ? input.type : input.localName;
  if (/^(?:button|submit|reset|image|file|hidden|password)$/.test(type)) return null;
  if (name) input.dataset.control = "";
  if (type !== "range") return input;
  const output = make("output");
  const unit = unitOf(from);
  // A label with an expression already says the value in its own words.
  const isSaid = from.closest("label")?.textContent.includes("{");
  const show = () => {
    if (!isSaid) output.textContent = input.value + unit;
    const [min, max] = [Number(input.min || 0), Number(input.max || 100)];
    input.style.setProperty("--at", String((input.value - min) / (max - min || 1)));
  };
  block.updates.push(show);
  return make("span", "ui-range", input, output);
}

const controls = () => root.querySelectorAll("[data-control]");

function readControl(input) {
  if (input.type === "checkbox") {
    if (!groups.get(input.name)) return input.checked;
    return [...controls()]
      .filter((entry) => entry.name === input.name && entry.checked)
      .map((entry) => entry.value);
  }
  if (input.type === "radio") {
    return [...controls()].find((entry) => entry.name === input.name && entry.checked)?.value ?? "";
  }
  if (input.type === "range" || input.type === "number")
    return input.value === "" ? "" : Number(input.value);
  if (input.multiple) return [...input.selectedOptions].map((option) => option.value);
  return input.value;
}

function writeControl(input, value) {
  if (input.type === "checkbox") {
    input.checked = Array.isArray(value) ? value.includes(input.value) : value === true;
  } else if (input.type === "radio") input.checked = input.value === uiText(value);
  else if (input.multiple) {
    for (const option of input.options)
      option.selected = Array.isArray(value) && value.includes(option.value);
  } else if (input.value !== uiText(value)) input.value = uiText(value);
}

function refresh() {
  for (const [name, value] of computed) state.set(name, value());
  for (const update of block.updates) update();
  for (const input of controls()) {
    if (state.has(input.name)) writeControl(input, state.get(input.name));
  }
  for (const input of root.querySelectorAll("[data-other]")) {
    const text = other.get(input.dataset.other) ?? "";
    if (input.value !== text) input.value = text;
  }
  // Ranges clamp what they are given, so their labels follow the control.
  for (const update of block.updates) update();
  for (const button of root.querySelectorAll("[data-send],button:not([type]),[type=submit]")) {
    button.disabled = !host.canSend || host.sent;
  }
  root.toggleAttribute("data-sent", host.sent);
}

let reporting = false;
function changed() {
  refresh();
  if (reporting) return;
  reporting = true;
  requestAnimationFrame(() => {
    reporting = false;
    report(false);
  });
}

function change(name, value) {
  if (value === undefined) state.delete(name);
  else state.set(name, value);
  changed();
}

function report(ready) {
  const fixed = new Set(computed.map(([name]) => name));
  post(UI_STATE_METHOD, {
    ready,
    values: Object.fromEntries([...state].filter(([name]) => !fixed.has(name))),
    other: Object.fromEntries(other),
  });
}

function send(text) {
  const message = text.trim();
  if (message === "" || !host.canSend || host.sent) return;
  post(UI_SEND_METHOD, { text: message });
}

const words = (element) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();

/** The form as the message a person would have typed: its title, then a line per answer. */
function formText(form, title) {
  const lines = [];
  const seen = new Set();
  for (const input of form.querySelectorAll("[data-control]")) {
    if (seen.has(input.name) || input.closest("[hidden]")) continue;
    seen.add(input.name);
    const caption = (entry) => {
      const label = entry.labels?.[0]?.cloneNode(true);
      label
        ?.querySelectorAll("input,select,textarea,output,svg")
        .forEach((inner) => inner.remove());
      return words(label);
    };
    const choices = input.type === "radio" || (input.type === "checkbox" && groups.get(input.name));
    const question = choices
      ? words(input.closest("fieldset")?.querySelector("legend"))
      : caption(input) || input.placeholder;
    const answer = choices
      ? [...form.querySelectorAll("[data-control]")]
          .filter((entry) => entry.name === input.name && entry.checked)
          .map((entry) => caption(entry) || entry.value)
          .join(", ")
      : input.type === "checkbox"
        ? input.checked
          ? "✓"
          : ""
        : input.localName === "select"
          ? [...input.selectedOptions].map((option) => option.label).join(", ")
          : input.value;
    if (answer !== "") lines.push(`- ${question || input.name}: ${answer}`);
  }
  for (const list of form.querySelectorAll("[data-rank]")) {
    const order = [...list.children].map((row, at) => `${at + 1}. ${words(row)}`).join(", ");
    lines.push(`- ${words(list.previousElementSibling) || list.dataset.rank}: ${order}`);
  }
  for (const [name, value] of state) {
    if (typeof value !== "boolean" || seen.has(name)) continue;
    const card = form.querySelector(`[data-card="${CSS.escape(name)}"]`);
    if (card)
      lines.push(
        `- ${words(card.firstElementChild)}: ${value ? card.dataset.yes : card.dataset.no}`,
      );
  }
  return [title, ...lines].filter(Boolean).join("\n");
}

// Names are known before anything is built, so text may use a control that comes after it.
function scan(fragment) {
  for (const element of fragment.querySelectorAll("*")) {
    const name = attr(element, "name");
    const tag = element.localName;
    if (name && /^(?:input|select|textarea|let|tabs|slides|rank|flow|card)$/.test(tag)) {
      declared.add(name);
      if (/^(?:input|select|textarea)$/.test(tag))
        groups.set(name, groups.has(name) || element.closest("[each]") !== null);
    }
    for (const step of splitUiAssignments(attr(element, "set") ?? "")) {
      const [, target] = UI_ASSIGNMENT.exec(step) ?? [];
      if (target) {
        declared.add(target);
        assigned.add(target);
      }
    }
  }
}

function addOtherAnswers() {
  for (const name of otherNames) {
    const last = [...controls()].findLast((input) => input.name === name);
    const label = last?.closest("label");
    if (!label) continue;
    const input = make("input");
    input.type = "text";
    input.placeholder = "Other…";
    input.dataset.other = name;
    label.after(make("label", "ui-other", input));
    input.addEventListener("input", () => {
      other.set(name, input.value);
      if (last.type === "radio" && input.value !== "") state.set(name, "");
      changed();
    });
  }
}

/** Says whether a wide table goes on past its right edge. */
const hintMore = (part) =>
  part.toggleAttribute("data-more", part.scrollLeft + part.clientWidth < part.scrollWidth - 4);

/** Boxes what stands on its own, and puts settings that follow each other in one row. */
function arrange() {
  for (const first of root.querySelectorAll("label:has(> input,> .ui-range)")) {
    const setting = (element) =>
      element?.localName === "label" &&
      !element.matches(".ui-other") &&
      !element.querySelector("[type=radio],[type=checkbox]");
    if (!setting(first) || first.parentElement.matches(".ui-controls,.ui-grid")) continue;
    const row = [first];
    while (setting(row.at(-1).nextElementSibling)) row.push(row.at(-1).nextElementSibling);
    if (row.length < 2) continue;
    const group = make("div", "ui-controls");
    first.before(group);
    group.append(...row);
  }
  for (const part of root.querySelectorAll(
    ".ui-chart,.ui-diagram,.ui-sheet,.ui-controls,.ui-grid > .ui-ring,.ui-grid > .ui-meter",
  )) {
    if (!part.parentElement.closest(".ui-panel,.ui-compare,label")) part.classList.add("ui-panel");
  }
}

// Pieces that play in one after another. A wrapper stays still so its parts are not moved twice.
const PIECES =
  "#t3-ui > *,#t3-ui > form > *,.ui-stack > *,.ui-row > *,.ui-grid > *,.ui-deck > *,.ui-step,.ui-tab > *,.ui-slide > *,fieldset > label,.ui-rank > li";
const WRAPPERS =
  "form,fieldset,.ui-stack,.ui-row,.ui-grid,.ui-deck,.ui-steps,.ui-tabs,.ui-slides,.ui-rank";

const styled = [...source.children].find(
  (element) => element.hasAttribute("theme") || element.hasAttribute("look"),
);
askForStyle(styled && attr(styled, "look"), styled && attr(styled, "theme"));
// The page wears it, so a reader's own choice can replace it.
styled?.removeAttribute("theme");
let dragging = false;
root.addEventListener("pointerdown", ({ target }) => (dragging = target.type === "range"), true);
window.addEventListener("pointerup", () => (dragging = false), true);

scan(source);
children(source, root, null, block);
arrange();
if (asking) addOtherAnswers();
for (const update of block.updates) update();
for (const input of controls()) {
  if (!state.has(input.name) || !assigned.has(input.name))
    state.set(input.name, readControl(input));
}
refresh();
for (const piece of root.querySelectorAll(PIECES)) {
  if (!piece.matches(WRAPPERS)) onEnter(piece, rise(piece));
}
settle();
const hints = new ResizeObserver((entries) => {
  for (const { target } of entries) hintMore(target.closest(".ui-scroll"));
});
for (const part of root.querySelectorAll(".ui-scroll")) {
  part.addEventListener("scroll", () => hintMore(part), { passive: true });
  hints.observe(part);
  hints.observe(part.firstElementChild);
}
document.body.append(makeLookMenu(icon("palette"), (style) => post(UI_STYLE_METHOD, style)));

root.addEventListener("input", ({ target }) => {
  if (!target.matches("[data-control]")) return;
  state.set(target.name, readControl(target));
  if (target.type === "radio") other.delete(target.name);
  changed();
});
root.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!event.isTrusted || asking) return;
  const form = event.target;
  const heading = form.querySelector("h1,h2,h3,h4") ?? root.querySelector("h1,h2,h3,h4");
  send(formText(form, words(heading) || document.title));
});
window.addEventListener("message", ({ source: from, data }) => {
  if (from !== window.parent || data?.jsonrpc !== "2.0" || data.method !== UI_HOST_METHOD) return;
  const { values, other: texts, canSend, sent, labels, style } = data.params ?? {};
  if (style && typeof style === "object") chooseStyle(style);
  if (values && typeof values === "object") {
    for (const name of declared) {
      if (Object.hasOwn(values, name)) state.set(name, values[name]);
      else if (typeof state.get(name) === "boolean" && !groups.has(name)) state.delete(name);
    }
  }
  if (texts && typeof texts === "object") {
    other.clear();
    for (const name of otherNames) {
      if (typeof texts[name] === "string") other.set(name, texts[name]);
    }
  }
  if (typeof canSend === "boolean") host.canSend = canSend;
  if (typeof sent === "boolean") host.sent = sent;
  if (typeof labels?.other === "string") {
    for (const input of root.querySelectorAll("[data-other]")) input.placeholder = labels.other;
  }
  refresh();
});
report(true);
