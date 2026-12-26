import { UI_COLOR_CHOICES, UI_LOOKS } from "./elements.ts";
import { appear } from "./motion.js";

const page = document.documentElement;
/** What the page asks for, and what the reader chose over it. */
const asked = { look: undefined, colors: undefined };
const chosen = { look: undefined, colors: undefined };
let refreshMenu = () => {};

function apply() {
  const look = chosen.look ?? asked.look ?? "clear";
  page.dataset.look = look;
  // Night is dark in a light app too, where the app's own accent could be too dark to see.
  const fallback = look === "night" ? "ocean" : undefined;
  const colors = chosen.colors ?? asked.colors ?? fallback;
  if (colors) page.dataset.theme = colors;
  else delete page.dataset.theme;
  refreshMenu();
}

/** A choice from the host, for a page the reader did not restyle themselves. */
export function chooseStyle({ look, colors } = {}) {
  chosen.look = UI_LOOKS.includes(look) ? look : undefined;
  chosen.colors = UI_COLOR_CHOICES.includes(colors) ? colors : undefined;
  apply();
}

export function askForStyle(look, colors) {
  if (UI_LOOKS.includes(look)) asked.look = look;
  if (colors) asked.colors = colors;
  const [savedLook, savedColors] = (page.dataset.uiStyle ?? "").split(".");
  chooseStyle({ look: savedLook, colors: savedColors });
}

/** The button in the corner that restyles the page, and through `report` every later one. */
export function makeLookMenu(icon, report) {
  const button = (label, ...children) => {
    const element = document.createElement("button");
    element.type = "button";
    element.title = label;
    element.setAttribute("aria-label", label);
    element.append(...children);
    return element;
  };
  const pick = (change) => {
    Object.assign(chosen, change);
    apply();
    appear(document.getElementById("t3-ui"));
    report({ look: chosen.look, colors: chosen.colors });
  };
  const looks = UI_LOOKS.map((look) => {
    const sample = document.createElement("span");
    sample.className = "ui-look-sample";
    sample.append(...[1, 2, 3].map(() => document.createElement("i")));
    const name = look[0].toUpperCase() + look.slice(1);
    const element = button(name, sample, name);
    element.dataset.sample = look;
    element.addEventListener("click", () => pick({ look }));
    return [element, () => page.dataset.look === look];
  });
  const colors = [undefined, ...UI_COLOR_CHOICES].map((set) => {
    const dot = document.createElement("span");
    dot.style.background = set
      ? "linear-gradient(135deg,var(--set-1) 50%,var(--set-2) 50%)"
      : "conic-gradient(#f97316,#ec4899,#6366f1,#0ea5e9,#22c55e,#f97316)";
    const element = button(set ? set[0].toUpperCase() + set.slice(1) : "Auto", dot);
    if (set) element.dataset.theme = set;
    element.addEventListener("click", () => pick({ colors: set }));
    return [element, () => chosen.colors === set];
  });
  const row = document.createElement("div");
  row.className = "ui-colors";
  row.append(...colors.map(([element]) => element));
  const menu = document.createElement("div");
  menu.hidden = true;
  menu.append(...looks.map(([element]) => element), row);
  const toggle = button("Style", icon);
  const show = (open) => {
    menu.hidden = !open;
    // A short page is a short frame, which would cut the menu off.
    document.body.style.minHeight = open
      ? `${Math.ceil(menu.getBoundingClientRect().bottom + window.scrollY) + 12}px`
      : "";
    toggle.setAttribute("aria-expanded", String(open));
    if (open) appear(menu);
  };
  toggle.addEventListener("click", () => show(menu.hidden));
  const corner = document.createElement("div");
  corner.className = "ui-looks";
  corner.append(toggle, menu);
  document.addEventListener("pointerdown", ({ target }) => {
    if (!corner.contains(target)) show(false);
  });
  corner.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || menu.hidden) return;
    event.stopPropagation();
    show(false);
    toggle.focus();
  });
  refreshMenu = () => {
    for (const [element, on] of [...looks, ...colors])
      element.setAttribute("aria-pressed", String(on()));
  };
  refreshMenu();
  keepCornerClear();
  return corner;
}

/** Starts the page lower where its first words or icon would sit under the corner's buttons. */
function keepCornerClear() {
  const root = document.getElementById("t3-ui");
  const inCorner = ({ left, right, top, bottom }) =>
    right > left &&
    right > page.clientWidth - 74 &&
    left < page.clientWidth &&
    bottom > 6 &&
    top < 38;
  let width = 0;
  const check = () => {
    document.body.removeAttribute("data-crowded");
    const range = document.createRange();
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let isCrowded = [...root.querySelectorAll(".ui-icon")].some((icon) =>
      inCorner(icon.getBoundingClientRect()),
    );
    while (!isCrowded && walk.nextNode()) {
      if (walk.currentNode.data.trim() === "") continue;
      range.selectNodeContents(walk.currentNode);
      isCrowded = [...range.getClientRects()].some(inCorner);
    }
    document.body.toggleAttribute("data-crowded", isCrowded);
  };
  new ResizeObserver(() => {
    if (page.clientWidth === width) return;
    width = page.clientWidth;
    check();
  }).observe(root);
  // Words take their final width only once the kit's fonts are in.
  document.fonts.ready.then(check);
}
