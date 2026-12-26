import { drawChart, onEnter } from "./motion.js";

const SVG = "http://www.w3.org/2000/svg";
const HEIGHT = 240;

export function svg(name, attributes = {}, ...children) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  element.append(...children);
  return element;
}

let gradients = 0;

/** A curve through every point that never overshoots one, so it cannot invent a peak. */
function curve(points) {
  if (points.length < 3) return `M${points.map((point) => point.join(" ")).join("L")}`;
  const slopes = points.slice(1).map(([x, y], at) => (y - points[at][1]) / (x - points[at][0]));
  const tangents = points.map((_, at) => {
    const [before, after] = [slopes[at - 1], slopes[at]];
    if (before === undefined) return after;
    if (after === undefined) return before;
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  let path = `M${points[0].join(" ")}`;
  for (let at = 1; at < points.length; at += 1) {
    const [[x0, y0], [x1, y1]] = [points[at - 1], points[at]];
    const third = (x1 - x0) / 3;
    path += `C${x0 + third} ${y0 + tangents[at - 1] * third} ${x1 - third} ${y1 - tangents[at] * third} ${x1} ${y1}`;
  }
  return path;
}

/** The small trend line of a stat. */
export function sparkline(values) {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const points = values.map((value, at) => [
    2 + (at * 92) / Math.max(1, values.length - 1),
    26 - ((value - low) / (high - low || 1)) * 24,
  ]);
  const path = curve(points);
  return svg(
    "svg",
    { viewBox: "0 0 96 28", class: "ui-spark", "aria-hidden": "true", preserveAspectRatio: "none" },
    svg("path", {
      d: `${path}V28H2Z`,
      class: "ui-area",
      fill: "currentColor",
      "fill-opacity": 0.14,
    }),
    svg("path", { d: path, class: "ui-line", stroke: "currentColor" }),
  );
}

/** Beside one leading part of a stack, the clear look lets the other recede. */
const color = (index, chart) =>
  chart?.type === "stack" && chart.series.length === 2 && index === 1
    ? "var(--chart-quiet, var(--chart-2))"
    : `var(--chart-${(index % 6) + 1})`;

function ticks(low, high) {
  const span = high - low || 1;
  const power = 10 ** Math.floor(Math.log10(span / 4));
  const step = [1, 2, 2.5, 5, 10].find((size) => span / (size * power) <= 5) * power;
  const first = Math.floor(low / step) * step;
  const values = [];
  for (let value = first; values.length < 12; value += step) {
    values.push(Number(value.toPrecision(12)));
    if (value >= high) break;
  }
  return values;
}

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const exact = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const shown = (value, unit) =>
  /^[$€£¥₫]$/.test(unit) ? unit + exact.format(value) : exact.format(value) + unit;

function donut(chart, series, tip) {
  const values = series[0]?.values ?? [];
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0);
  const drawing = svg("svg", { viewBox: "0 0 180 180", class: "ui-donut", role: "img" });
  let angle = -Math.PI / 2;
  values.forEach((value, index) => {
    const share = total === 0 ? 0 : Math.max(0, value) / total;
    if (share === 0) return;
    // A full circle needs two arcs, so it stops just short of closing.
    const end = angle + Math.min(share, 0.9999) * 2 * Math.PI;
    const at = (radius, turn) => `${90 + radius * Math.cos(turn)} ${90 + radius * Math.sin(turn)}`;
    const large = share > 0.5 ? 1 : 0;
    const slice = svg("path", {
      d: `M${at(84, angle)}A84 84 0 ${large} 1 ${at(84, end)}L${at(54, end)}A54 54 0 ${large} 0 ${at(54, angle)}Z`,
      fill: color(index),
      class: "ui-slice",
    });
    const text = `${chart.labels[index]}: ${shown(value, chart.unit)} (${Math.round(share * 100)}%)`;
    tip(slice, () => text);
    drawing.append(slice);
    angle = end;
  });
  drawing.append(
    svg(
      "text",
      { x: 90, y: 96, "text-anchor": "middle", class: "ui-donut-total" },
      shown(total, chart.unit),
    ),
  );
  return drawing;
}

function axes(chart, series, width, tip) {
  const stacked = chart.type === "stack";
  const bars = stacked || chart.type === "bar";
  const all = stacked
    ? chart.labels.map((_, at) => series.reduce((sum, { values }) => sum + (values[at] || 0), 0))
    : series.flatMap((entry) => entry.values.filter(Number.isFinite));
  const low = Math.min(...all, bars || chart.type === "area" ? 0 : Infinity);
  const high = Math.max(...all, bars || chart.type === "area" ? 0 : -Infinity);
  const marks = ticks(all.length ? low : 0, all.length ? high : 1);
  // Stacks often share one total, so they fill the plot rather than stop short of a round number.
  const [bottom, top] = [marks[0], stacked && high > 0 ? high : marks.at(-1)];
  while (marks.at(-1) > top) marks.pop();
  const left = 12 + Math.max(...marks.map((mark) => compact.format(mark).length)) * 7;
  const plotWidth = Math.max(40, width - left - 8);
  const plotHeight = HEIGHT - 34;
  const y = (value) => 8 + plotHeight * (1 - (value - bottom) / (top - bottom || 1));
  const count = Math.max(1, chart.labels.length);
  const band = plotWidth / count;
  const x = (index) =>
    bars || count === 1 ? left + band * (index + 0.5) : left + (plotWidth * index) / (count - 1);
  const drawing = svg("svg", { width, height: HEIGHT, class: "ui-axes", role: "img" });

  for (const mark of marks) {
    drawing.append(
      svg("line", { x1: left, x2: width - 8, y1: y(mark), y2: y(mark), class: "ui-gridline" }),
      svg("text", { x: left - 6, y: y(mark) + 4, "text-anchor": "end" }, compact.format(mark)),
    );
  }
  const longest = Math.max(...chart.labels.map((label) => label.length), 1) * 7.2 + 14;
  const every = Math.max(
    1,
    Math.ceil(longest / (bars ? band : plotWidth / Math.max(1, count - 1))),
  );
  chart.labels.forEach((label, index) => {
    if (index % every !== 0) return;
    const anchor =
      bars || count === 1
        ? "middle"
        : index === 0
          ? "start"
          : index === count - 1
            ? "end"
            : "middle";
    const limit = Math.max(3, Math.floor((band * every) / 6.4));
    const text = label.length > limit && bars ? `${label.slice(0, limit - 1)}…` : label;
    drawing.append(svg("text", { x: x(index), y: HEIGHT - 6, "text-anchor": anchor }, text));
  });

  const tops = chart.labels.map(() => 0);
  series.forEach((entry, position) => {
    if (stacked) {
      const size = Math.max(2, Math.min(64, band - Math.min(7, band * 0.16)));
      entry.values.forEach((value, index) => {
        if (!(value > 0)) return;
        const from = y(tops[index]);
        tops[index] += value;
        const height = Math.max(1.5, from - y(tops[index]) - (position === 0 ? 0 : 3));
        drawing.append(
          svg("rect", {
            class: "ui-bar",
            "data-at": index,
            x: x(index) - size / 2,
            y: from - height - (position === 0 ? 0 : 3),
            width: size,
            height,
            rx: Math.min(9, size / 4, height / 2),
            fill: color(entry.index, chart),
          }),
        );
      });
      return;
    }
    if (bars) {
      const size = Math.min(54, (band * 0.8) / series.length);
      entry.values.forEach((value, index) => {
        if (!Number.isFinite(value)) return;
        const barHeight = Math.abs(y(value) - y(0));
        drawing.append(
          svg("rect", {
            class: value < 0 ? "ui-bar ui-bar-below" : "ui-bar",
            "data-at": index,
            x: x(index) - (size * series.length) / 2 + size * position + 1,
            y: Math.min(y(value), y(0)),
            width: Math.max(1, size - 3),
            height: Math.max(1, barHeight),
            rx: Math.min(10, size / 3.4, barHeight / 2),
            fill: color(entry.index, chart),
          }),
        );
      });
      return;
    }
    const points = entry.values.flatMap((value, index) =>
      Number.isFinite(value) ? [[x(index), y(value)]] : [],
    );
    if (points.length === 0) return;
    const path = curve(points);
    if (chart.type === "area") {
      const base = y(Math.max(bottom, 0));
      const fade = `ui-fade-${++gradients}`;
      const stop = (offset, opacity) =>
        svg("stop", { offset, "stop-color": color(entry.index, chart), "stop-opacity": opacity });
      drawing.append(
        svg("linearGradient", { id: fade, x1: 0, y1: 0, x2: 0, y2: 1 }, stop(0, 0.32), stop(1, 0)),
        svg("path", {
          d: `${path}L${points.at(-1)[0]} ${base}L${points[0][0]} ${base}Z`,
          fill: `url(#${fade})`,
          class: "ui-area",
        }),
      );
    }
    drawing.append(svg("path", { d: path, stroke: color(entry.index, chart), class: "ui-line" }));
    if (points.length === 1) {
      const [[cx, cy]] = points;
      drawing.append(svg("circle", { cx, cy, r: 4, fill: color(entry.index, chart) }));
    }
  });

  const guide = svg("line", { y1: 8, y2: 8 + plotHeight, class: "ui-guide", visibility: "hidden" });
  const dots = bars
    ? []
    : series.map((entry) =>
        svg("circle", {
          r: 4.5,
          class: "ui-dot",
          fill: color(entry.index, chart),
          visibility: "hidden",
        }),
      );
  drawing.append(guide, ...dots);
  chart.labels.forEach((label, index) => {
    const half = bars || count === 1 ? band / 2 : plotWidth / (count - 1) / 2;
    const target = svg("rect", {
      x: x(index) - half,
      y: 0,
      width: half * 2,
      height: HEIGHT,
      fill: "transparent",
    });
    tip(
      target,
      () =>
        [
          label,
          ...series.map((entry) => `${entry.name}: ${shown(entry.values[index], chart.unit)}`),
        ].join("\n"),
      (on) => {
        for (const bar of bars ? drawing.querySelectorAll(".ui-bar") : [])
          bar.classList.toggle("ui-read", bar.dataset.at === String(index));
        guide.setAttribute("visibility", on && !bars ? "visible" : "hidden");
        guide.setAttribute("x1", x(index));
        guide.setAttribute("x2", x(index));
        dots.forEach((dot, at) => {
          const value = series[at].values[index];
          dot.setAttribute("visibility", on && Number.isFinite(value) ? "visible" : "hidden");
          if (!Number.isFinite(value)) return;
          dot.setAttribute("cx", x(index));
          dot.setAttribute("cy", y(value));
        });
      },
    );
    drawing.append(target);
  });
  return drawing;
}

/** A chart that redraws for its width and data. `set` takes `{ type, unit, labels, series }`. */
export function makeChart() {
  const host = document.createElement("figure");
  host.className = "ui-chart";
  const plot = document.createElement("div");
  const legend = document.createElement("div");
  legend.className = "ui-legend";
  const bubble = document.createElement("div");
  bubble.className = "ui-tip";
  bubble.hidden = true;
  plot.className = "ui-plot";
  host.append(legend, plot);
  const hidden = new Set();
  let chart;
  let width = 0;

  const tip = (target, text, mark) => {
    const show = (event) => {
      bubble.textContent = text();
      bubble.hidden = false;
      plot.dataset.reading = "";
      const box = plot.getBoundingClientRect();
      const left = event.clientX - box.left;
      bubble.style.left = `${Math.max(0, Math.min(box.width - bubble.offsetWidth, left + 12))}px`;
      bubble.style.top = `${Math.max(0, event.clientY - box.top - bubble.offsetHeight - 10)}px`;
      mark?.(true);
    };
    target.addEventListener("pointermove", show);
    target.addEventListener("pointerdown", show);
    target.addEventListener("pointerleave", () => {
      bubble.hidden = true;
      delete plot.dataset.reading;
      mark?.(false);
    });
  };

  function draw() {
    if (chart === undefined || width === 0) return;
    const round = chart.type === "donut";
    const series = chart.series
      .map((entry, index) => ({ ...entry, index }))
      .filter((entry) => round || !hidden.has(entry.name));
    const drawing = round ? donut(chart, series, tip) : axes(chart, series, width, tip);
    drawing.setAttribute(
      "aria-label",
      chart.series
        .map(
          (entry) =>
            `${entry.name}: ${chart.labels.map((label, at) => `${label} ${entry.values[at]}`).join(", ")}`,
        )
        .join(". ")
        .slice(0, 1000),
    );
    plot.replaceChildren(drawing, bubble);
    host.classList.toggle("ui-chart-round", round);
    const names = round ? chart.labels : chart.series.map((entry) => entry.name);
    legend.hidden = names.length < 2;
    legend.replaceChildren(
      ...names.map((name, index) => {
        const entry = document.createElement(round ? "span" : "button");
        if (!round) {
          entry.type = "button";
          entry.setAttribute("aria-pressed", String(!hidden.has(name)));
          entry.addEventListener("click", () => {
            if (!hidden.delete(name) && hidden.size < names.length - 1) hidden.add(name);
            draw();
          });
        }
        const swatch = document.createElement("i");
        swatch.style.background = round ? color(index) : color(index, chart);
        const value = round ? ` ${shown(chart.series[0]?.values[index] ?? 0, chart.unit)}` : "";
        entry.append(swatch, name + value);
        return entry;
      }),
    );
  }

  new ResizeObserver(([entry]) => {
    const next = Math.floor(entry.contentRect.width);
    if (next === width) return;
    width = next;
    draw();
  }).observe(plot);
  let last;
  onEnter(host, drawChart(plot));
  return {
    host,
    set(next) {
      const key = JSON.stringify(next);
      if (key === last) return;
      last = key;
      chart = next;
      draw();
    },
  };
}
