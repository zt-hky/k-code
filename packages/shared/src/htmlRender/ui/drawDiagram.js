import { svg } from "./chart.js";
import { onEnter, playDiagram, runWhileSeen } from "./motion.js";

// Boxes are HTML over an SVG of the lines, so they take the look's own surfaces, text and shadows.
const make = (tag, className, ...children) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children.filter((child) => child !== null && child !== undefined));
  return element;
};

/** The route with its corners rounded. */
function roundedPath(points, radius = 12) {
  const [first, ...rest] = points;
  let path = `M${first[0]} ${first[1]}`;
  rest.forEach(([x, y], at) => {
    const next = rest[at + 1];
    if (!next) {
      path += `L${x} ${y}`;
      return;
    }
    const [px, py] = at === 0 ? first : rest[at - 1];
    const before = Math.hypot(x - px, y - py);
    const after = Math.hypot(next[0] - x, next[1] - y);
    const r = Math.min(radius, before / 2, after / 2);
    const toward = (tx, ty, length) => [
      x + ((tx - x) * r) / (length || 1),
      y + ((ty - y) * r) / (length || 1),
    ];
    const [a, b] = [toward(px, py, before), toward(next[0], next[1], after)];
    path += `L${a[0]} ${a[1]}Q${x} ${y} ${b[0]} ${b[1]}`;
  });
  return path;
}

const place = (element, { x, y, width, height }) => {
  Object.assign(element.style, {
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    height: `${height}px`,
  });
  return element;
};

/** Every node that leads to this one, or that it leads to, with the edges between them. */
function related(diagram, id) {
  const nodes = new Set([id]);
  const edges = new Set();
  for (const [from, to] of [
    ["from", "to"],
    ["to", "from"],
  ]) {
    const queue = [id];
    const seen = new Set(queue);
    while (queue.length > 0) {
      const at = queue.pop();
      diagram.edges.forEach((edge, index) => {
        if (edge[from] !== at) return;
        edges.add(index);
        nodes.add(edge[to]);
        if (!seen.has(edge[to])) {
          seen.add(edge[to]);
          queue.push(edge[to]);
        }
      });
    }
  }
  return { nodes, edges };
}

let arrows = 0;

/**
 * Draws a graph the server has placed. `options` has `icon(name)`, whether it is `live`, and
 * `pick(id)` when its boxes can be chosen. Returns the element and `mark(id)`.
 */
export function drawGraph({ diagram, across, down, tight }, { icon, live, pick }) {
  const canvas = make("div", "ui-map");
  const view = make("div", "ui-mapview", canvas);
  const host = make("div", "ui-diagram", view);
  if (live) host.dataset.flowing = "";
  let boxes = new Map();
  let lines = [];
  let picked;
  let scale = 1;
  let fit = 1;
  let current;

  const show = (id) => {
    host.toggleAttribute("data-tracing", id !== undefined);
    const near = id === undefined ? undefined : related(diagram, id);
    for (const [name, box] of boxes)
      box.classList.toggle("ui-near", near?.nodes.has(name) ?? false);
    lines.forEach((parts, index) => {
      for (const part of parts) part.classList.toggle("ui-near", near?.edges.has(index) ?? false);
    });
  };
  const mark = (id) => {
    picked = boxes.has(id) ? id : undefined;
    for (const [name, box] of boxes) {
      if (box.hasAttribute("role")) box.setAttribute("aria-pressed", String(name === id));
    }
    show(picked);
  };

  function draw(layout) {
    const arrow = `ui-tip-${++arrows}`;
    const tip = svg(
      "marker",
      {
        id: arrow,
        viewBox: "0 0 10 10",
        refX: 8.5,
        refY: 5,
        markerWidth: 9,
        markerHeight: 9,
        markerUnits: "userSpaceOnUse",
        orient: "auto-start-reverse",
      },
      svg("path", { d: "M1.500 1.200L8.500 5L1.500 8.800", class: "ui-tiphead" }),
    );
    const sheet = svg(
      "svg",
      { width: layout.width, height: layout.height, class: "ui-lines", "aria-hidden": "true" },
      svg("defs", {}, tip),
    );
    const labels = [];
    lines = diagram.edges.map((edge, index) => {
      const { points = [], label } = layout.edges[index] ?? {};
      if (points.length < 2) return [];
      const d = roundedPath(points);
      const line = svg("path", {
        d,
        class: `ui-edge${edge.dashed ? " ui-edge-dashed" : ""}${edge.thick ? " ui-edge-thick" : ""}`,
        ...(edge.arrow === "none" ? {} : { "marker-end": `url(#${arrow})` }),
        ...(edge.arrow === "both" ? { "marker-start": `url(#${arrow})` } : {}),
      });
      const signal = svg("path", { d, class: "ui-signal", pathLength: 100 });
      sheet.append(line, signal);
      const parts = [line, signal];
      if (edge.label !== "" && label) {
        const text = make("span", "ui-edge-label", edge.label);
        text.style.left = `${label[0]}px`;
        text.style.top = `${label[1]}px`;
        labels.push(text);
        parts.push(text);
      }
      return parts;
    });
    const byId = new Map(diagram.nodes.map((node) => [node.id, node]));
    const tint = new Map(diagram.groups.map(({ id }, at) => [id, (at % 6) + 1]));
    const groups = layout.groups.map((box) => {
      const frame = place(make("div", "ui-group"), box);
      frame.style.setProperty("--hue", `var(--chart-${tint.get(box.id)})`);
      return frame;
    });
    // Over the lines, which may enter a group through its name.
    const names = layout.groups.flatMap((box, at) => {
      const { title } = diagram.groups.find(({ id }) => id === box.id);
      if (title === "") return [];
      const name = make("span", "ui-group-name", title);
      name.style.cssText = `left:${box.x}px;top:${box.y}px;max-width:${box.width}px`;
      name.style.setProperty("--hue", groups[at].style.getPropertyValue("--hue"));
      return [name];
    });
    boxes = new Map(
      layout.nodes.map((box) => {
        const node = byId.get(box.id);
        const element = place(make("div", `ui-box ui-box-${node.shape}`), box);
        element.dataset.id = node.id;
        if (node.status) element.dataset.status = node.status;
        if (node.group)
          element.style.setProperty("--group", `var(--chart-${tint.get(node.group)})`);
        if (node.rows) {
          element.classList.add("ui-entity");
          element.append(
            make("strong", "", icon("table"), node.title),
            ...node.rows.map(([name, type, key]) =>
              make(
                "div",
                "",
                make("span", "", name),
                key && make("b", "", key),
                make("small", "", type),
              ),
            ),
          );
        } else if (node.shape === "dot") {
          if (node.detail === "end") element.classList.add("ui-box-end");
        } else {
          const drawing = icon(node.icon);
          element.append(
            ...(drawing ? [make("span", "ui-box-icon", drawing)] : []),
            make(
              "span",
              "ui-box-text",
              make("strong", "", node.title),
              node.detail && make("small", "", node.detail),
            ),
            ...(node.status ? [make("span", "ui-status")] : []),
          );
        }
        if (pick && node.shape !== "dot") {
          element.setAttribute("role", "button");
          element.tabIndex = 0;
          pick(element, node.id);
        }
        element.addEventListener("pointerenter", ({ pointerType }) => {
          if (pointerType === "mouse") show(node.id);
        });
        element.addEventListener("pointerleave", () => show(picked));
        return [node.id, element];
      }),
    );
    canvas.style.width = `${layout.width}px`;
    canvas.style.height = `${layout.height}px`;
    canvas.replaceChildren(...groups, sheet, ...names, ...labels, ...boxes.values());
    mark(picked);
  }

  const zoom = (next, atX = 0.5, atY = 0.5) => {
    const before = scale;
    scale = Math.min(2, Math.max(fit, next));
    const [x, y] = [view.clientWidth * atX, view.clientHeight * atY];
    const [left, top] = [(view.scrollLeft + x) / before, (view.scrollTop + y) / before];
    canvas.style.zoom = String(scale);
    // Laid out at its full size, so zooming in scrolls inside the frame rather than growing it.
    if (scale === fit) view.style.height = `${Math.ceil(current.height * fit)}px`;
    view.scrollTo(left * scale - x, top * scale - y);
    host.toggleAttribute("data-zoomed", scale > fit + 0.01);
  };
  const tools = make(
    "div",
    "ui-zoom",
    ...[
      ["Zoom out", "minus", () => zoom(scale / 1.35)],
      ["Zoom in", "plus", () => zoom(scale * 1.35)],
    ].map(([name, glyph, action]) => {
      const button = make("button", "", icon(glyph));
      button.type = "button";
      button.setAttribute("aria-label", name);
      button.addEventListener("click", action);
      return button;
    }),
  );
  host.append(tools);
  view.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const box = view.getBoundingClientRect();
      zoom(
        scale * Math.exp(-event.deltaY / 240),
        (event.clientX - box.left) / box.width,
        (event.clientY - box.top) / box.height,
      );
    },
    { passive: false },
  );
  view.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || !host.hasAttribute("data-zoomed"))
      return;
    const start = [event.clientX + view.scrollLeft, event.clientY + view.scrollTop];
    const move = ({ clientX, clientY }) => view.scrollTo(start[0] - clientX, start[1] - clientY);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", () => window.removeEventListener("pointermove", move), {
      once: true,
    });
  });

  new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width;
    if (width === 0) return;
    const [asked, turned] = diagram.horizontal ? [across, down] : [down, across];
    const room = (layout) => Math.min(1, width / layout.width);
    // The way the agent asked for, unless it would shrink past easy reading and turning helps.
    let layout = room(asked) < 0.78 && room(turned) > room(asked) * 1.15 ? turned : asked;
    if (room(layout) < 0.78 && room(tight) > room(layout) * 1.1) layout = tight;
    if (layout !== current) {
      host.toggleAttribute("data-tight", layout === tight);
      current = layout;
      draw(layout);
    }
    fit = Math.max(0.5, room(layout));
    scale = fit;
    zoom(fit);
    host.toggleAttribute("data-dense", fit < 0.75);
  }).observe(view);
  onEnter(host, playDiagram(host));
  runWhileSeen(host);
  return { host, mark };
}

/** Draws a sequence diagram: a column per participant and a row per message. */
export function drawSequence(diagram, { icon, live }) {
  const host = make("div", "ui-diagram ui-sequence ui-scroll");
  if (live) host.dataset.flowing = "";
  const columns = new Map(diagram.actors.map(({ id }, at) => [id, at]));
  const count = diagram.actors.length;
  const track = make("div", "ui-track");
  host.style.setProperty("--actors", String(count));
  host.append(
    ...diagram.actors.map(({ title, icon: glyph }, at) => {
      const drawing = icon(glyph);
      const actor = make(
        "div",
        "ui-actor",
        drawing && make("span", "ui-box-icon", drawing),
        make("strong", "", title),
      );
      actor.style.gridColumn = String(at + 1);
      actor.style.setProperty("--hue", `var(--chart-${(at % 6) + 1})`);
      return actor;
    }),
    track,
  );
  let depth = 0;
  const middle = (at) => ((at + 0.5) / count) * 100;
  for (const step of diagram.steps) {
    if (step.kind === "close") {
      depth = Math.max(0, depth - 1);
      track.append(make("div", "ui-block-end"));
      continue;
    }
    const row = make("div", `ui-turn ui-turn-${step.kind}`);
    if (step.kind === "open" || step.kind === "else") {
      if (step.kind === "open") depth += 1;
      row.append(make("span", "", step.text));
    } else if (step.kind === "note") {
      const at = step.over.map((id) => columns.get(id));
      const [from, to] = [Math.min(...at), Math.max(...at)];
      const note = make("span", "", step.text);
      note.style.left = `${(from / count) * 100}%`;
      note.style.width = `${((to - from + 1) / count) * 100}%`;
      row.append(note);
    } else {
      const [from, to] = [columns.get(step.from), columns.get(step.to)];
      const [low, high] = [middle(Math.min(from, to)), middle(Math.max(from, to))];
      const self = from === to;
      const line = make("i", step.dashed ? "ui-reply" : "");
      line.style.left = `${low}%`;
      line.style.width = self ? "34px" : `${high - low}%`;
      line.dataset.way = self ? "self" : to > from ? "right" : "left";
      row.style.setProperty("--hue", `var(--chart-${(from % 6) + 1})`);
      const text = make("span", "", step.text);
      const spare = Math.max(0, 34 / count);
      text.style.left = `${self ? low : Math.max(0, low - spare)}%`;
      text.style.width = `${self ? 100 / count : Math.min(100, high - low + spare * 2)}%`;
      row.append(text, line);
    }
    row.style.setProperty("--depth", String(depth));
    if (depth > 0) row.classList.add("ui-inside");
    track.append(row);
  }
  onEnter(host, playDiagram(host));
  runWhileSeen(host);
  return { host };
}
