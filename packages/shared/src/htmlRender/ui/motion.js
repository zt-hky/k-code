import { spring, stagger } from "motion";
import { animate } from "motion/mini";

// Motion explains a change and then gets out of the way: nothing waits hidden for its turn, nothing
// loops off screen, and a reader who asked for less movement gets none.
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const SOFT = { type: spring, duration: 0.45, bounce: 0.16 };
const LEAVE = { duration: 0.18, ease: "ease-in" };

/** Off while the page is drawn from its first state, and for a page the reader has already seen. */
const page = { settled: false };
export const settle = () => (page.settled = true);
const moves = () => !reduced.matches && !document.hidden;
const enters = () => moves() && !document.documentElement.hasAttribute("data-still");

const SCENES = {
  slide: (way) => [`translateX(${way * 36}px)`, `translateX(${way * -36}px)`],
  rise: (way) => [`translateY(${way * 24}px)`, `translateY(${way * -24}px)`],
  zoom: (way) => [`scale(${1 - way * 0.06})`, `scale(${1 + way * 0.06})`],
  flip: (way) => [
    `perspective(900px) rotateY(${way * 55}deg)`,
    `perspective(900px) rotateY(${way * -55}deg)`,
  ],
  fade: () => ["none", "none"],
};

const leaving = new WeakMap();

/** Changes the scene from one panel to the next; `way` is 1 going forward and -1 going back. */
export function swap(from, to, effect, way) {
  leaving.delete(to);
  to.classList.remove("ui-leaving");
  to.inert = false;
  to.hidden = false;
  if (!from || from === to) return;
  if (!page.settled || !moves()) {
    from.hidden = true;
    return;
  }
  const [start, end] = (SCENES[effect] ?? SCENES.slide)(way);
  const turn = Symbol();
  leaving.set(from, turn);
  from.classList.add("ui-leaving");
  from.inert = true;
  animate(from, { opacity: 0, transform: end }, LEAVE).finished.then(() => {
    if (leaving.get(from) !== turn) return;
    from.classList.remove("ui-leaving");
    from.inert = false;
    from.hidden = true;
  });
  animate(to, { opacity: [0, 1], transform: [start, "none"] }, SOFT);
}

/** Something that was not on the page a moment ago, such as an `if` that turned true. */
export function appear(element) {
  if (!page.settled || !moves()) return;
  // A drawing places its shapes with `transform`, which an animation would replace.
  if (element instanceof SVGElement) return void animate(element, { opacity: [0, 1] }, LEAVE);
  animate(element, { opacity: [0, 1], transform: ["translateY(8px) scale(0.98)", "none"] }, SOFT);
}

const entrances = new Map();
const viewport = new IntersectionObserver((entries) => {
  let at = 0;
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    viewport.unobserve(target);
    // Called before the frame is painted, so nothing is seen twice.
    if (enters()) entrances.get(target)?.(Math.min(at, 12) * 0.045);
    entrances.delete(target);
    at += 1;
  }
});

/** Runs `play(delay)` the first time the reader sees the element. */
export function onEnter(element, play) {
  const before = entrances.get(element);
  entrances.set(
    element,
    before
      ? (delay) => {
          before(delay);
          play(delay);
        }
      : play,
  );
  viewport.observe(element);
}

export const rise = (element) => (delay) =>
  animate(
    element,
    { opacity: [0, 1], transform: ["translateY(8px) scale(0.985)", "none"] },
    { ...SOFT, delay },
  );

/** Lets an element fall back to its place from where a finger left it. */
export const release = (element, from) =>
  moves() && animate(element, { transform: [from, "none"] }, { ...SOFT, bounce: 0.28 });

/** Throws an answered card to its side and back into the list. */
export const toss = (element, way) =>
  moves() &&
  animate(
    element,
    { transform: [`translateX(${way * 70}px) rotate(${way * 3}deg)`, "none"] },
    { ...SOFT, bounce: 0.3 },
  );

/** Rolls a figure into place, character by character, so any number format works. */
export const roll = (line) => (delay) => {
  const text = line.textContent;
  if (!/\d/.test(text) || text.length > 16) return;
  const digits = Array.from(text, (character) => {
    const digit = document.createElement("span");
    digit.className = "ui-digit";
    digit.textContent = character;
    return digit;
  });
  line.replaceChildren(...digits);
  animate(
    digits,
    { opacity: [0, 1], transform: ["translateY(0.5em)", "none"] },
    { ...SOFT, delay: stagger(0.03, { startDelay: delay + 0.08 }) },
  ).finished.then(() => {
    // The figure may have changed meanwhile, which already put plain text back.
    if (digits[0].parentNode === line) line.textContent = text;
  });
};

/** Draws a chart in: bars grow from the axis, lines are traced, slices turn into place. */
export const drawChart = (plot) => (delay) => {
  const all = (selector) => [...plot.querySelectorAll(selector)];
  const bars = all(".ui-bar");
  const slices = all(".ui-slice");
  if (bars.length > 0) {
    const gap = Math.min(0.04, 0.6 / bars.length);
    animate(
      bars,
      { transform: ["scaleY(0)", "scaleY(1)"] },
      { ...SOFT, duration: 0.7, delay: stagger(gap, { startDelay: delay }) },
    );
  }
  if (slices.length > 0) {
    animate(
      slices,
      { opacity: [0, 1], transform: ["rotate(-40deg) scale(0.9)", "none"] },
      { ...SOFT, duration: 0.7, delay: stagger(0.06, { startDelay: delay }) },
    );
  }
  for (const line of all(".ui-line")) {
    const length = line.getTotalLength();
    line.style.strokeDasharray = `${length}`;
    animate(
      line,
      { strokeDashoffset: [length, 0] },
      { duration: 0.9, delay, ease: "ease-out" },
    ).finished.then(() => line.style.removeProperty("stroke-dasharray"));
  }
  for (const area of all(".ui-area")) {
    animate(area, { opacity: [0, 1] }, { duration: 0.6, delay: delay + 0.35 });
  }
};

/** Draws a diagram in reading order: each box, then the lines between them. */
export const playDiagram = (host) => (delay) => {
  const all = (selector) => [...host.querySelectorAll(selector)];
  const boxes = all(".ui-box,.ui-actor,.ui-turn");
  if (boxes.length === 0) return;
  const gap = Math.min(0.06, 0.9 / boxes.length);
  animate(
    boxes,
    { opacity: [0, 1], transform: ["translateY(6px) scale(0.94)", "none"] },
    { ...SOFT, delay: stagger(gap, { startDelay: delay }) },
  );
  const lines = all(".ui-edge,.ui-edge-label,.ui-group");
  if (lines.length > 0) {
    animate(lines, { opacity: [0, 1] }, { duration: 0.4, delay: delay + gap * boxes.length * 0.5 });
  }
};

const running = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries)
    target.toggleAttribute("data-live", isIntersecting);
});
/** Marks the element with `data-live` while it is on screen, for what should not run unseen. */
export const runWhileSeen = (element) => running.observe(element);
