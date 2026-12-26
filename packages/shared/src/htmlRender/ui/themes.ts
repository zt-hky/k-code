import { clampChroma, converter, formatHex, wcagContrast } from "culori";

import { UI_COLOR_CHOICES } from "./elements.ts";

/**
 * Ready-made color sets a UI kit page picks with `theme="name"`. Each holds only a brand and an
 * accent color; everything else is worked out from them, so no set can ship unreadable text.
 * Pairings follow the industry table of nextlevelbuilder/ui-ux-pro-max-skill (MIT).
 */
interface UiTheme {
  readonly brand: string;
  readonly accent: string;
}

export const UI_THEMES: Readonly<Record<string, UiTheme>> = {
  // Technology
  saas: { brand: "#2563eb", accent: "#ea580c" },
  ai: { brand: "#7c3aed", accent: "#0891b2" },
  devtools: { brand: "#16a34a", accent: "#0ea5e9" },
  security: { brand: "#1e3a5f", accent: "#22c55e" },
  analytics: { brand: "#1e40af", accent: "#d97706" },
  // Money and trade
  finance: { brand: "#1e3a8a", accent: "#a16207" },
  crypto: { brand: "#f59e0b", accent: "#8b5cf6" },
  commerce: { brand: "#059669", accent: "#ea580c" },
  luxury: { brand: "#1c1917", accent: "#a16207" },
  realestate: { brand: "#0f766e", accent: "#0369a1" },
  // Health and care
  health: { brand: "#0891b2", accent: "#059669" },
  wellness: { brand: "#8b5cf6", accent: "#059669" },
  beauty: { brand: "#ec4899", accent: "#8b5cf6" },
  fitness: { brand: "#f97316", accent: "#22c55e" },
  pets: { brand: "#f97316", accent: "#2563eb" },
  // Food, travel and leisure
  food: { brand: "#dc2626", accent: "#a16207" },
  coffee: { brand: "#92400e", accent: "#d97706" },
  travel: { brand: "#0ea5e9", accent: "#ea580c" },
  events: { brand: "#db2777", accent: "#a16207" },
  sports: { brand: "#dc2626", accent: "#f59e0b" },
  gaming: { brand: "#7c3aed", accent: "#f43f5e" },
  music: { brand: "#4338ca", accent: "#22c55e" },
  // People and public life
  education: { brand: "#4f46e5", accent: "#ea580c" },
  kids: { brand: "#f472b6", accent: "#16a34a" },
  hr: { brand: "#0369a1", accent: "#16a34a" },
  legal: { brand: "#1e3a8a", accent: "#b45309" },
  government: { brand: "#0f172a", accent: "#0369a1" },
  nonprofit: { brand: "#0891b2", accent: "#ea580c" },
  news: { brand: "#dc2626", accent: "#1e40af" },
  social: { brand: "#e11d48", accent: "#2563eb" },
  creative: { brand: "#ec4899", accent: "#0891b2" },
  // Industry and science
  logistics: { brand: "#ea580c", accent: "#2563eb" },
  construction: { brand: "#64748b", accent: "#ea580c" },
  automotive: { brand: "#1e293b", accent: "#dc2626" },
  energy: { brand: "#059669", accent: "#f59e0b" },
  agriculture: { brand: "#15803d", accent: "#a16207" },
  science: { brand: "#0ea5e9", accent: "#059669" },
  // Moods
  ocean: { brand: "#0284c7", accent: "#0d9488" },
  forest: { brand: "#166534", accent: "#d97706" },
  sunset: { brand: "#f97316", accent: "#db2777" },
  aurora: { brand: "#6366f1", accent: "#14b8a6" },
  candy: { brand: "#d946ef", accent: "#f59e0b" },
  mono: { brand: "#18181b", accent: "#71717a" },
};

const oklch = converter("oklch");
const WHITE = "#ffffff";
const INK = "#0d0d12";
/** The hardest page color text has to hold up against; app themes stay on the easy side of these. */
const PAPER = { light: "#eef0f3", dark: "#2a2a2e" } as const;

const hex = (l: number, c: number, h: number) =>
  formatHex(clampChroma({ mode: "oklch", l, c, h }, "oklch"));

/** The same color, moved in lightness only as far as `ratio` against `paper` asks for. */
function readable(color: string, paper: string, ratio: number): string {
  const { l, c, h = 0 } = oklch(color)!;
  const step = wcagContrast(paper, WHITE) < wcagContrast(paper, "#000000") ? -0.01 : 0.01;
  let result = color;
  for (let at = l; at > 0 && at < 1 && wcagContrast(result, paper) < ratio; at += step) {
    result = hex(at, c, h);
  }
  return result;
}

const hueGap = (left: number, right: number) => {
  const gap = Math.abs(left - right) % 360;
  return Math.min(gap, 360 - gap);
};

/** Six chart colors: the theme's own two, then whichever hue is farthest from those already used. */
function chartColors(theme: UiTheme, mode: keyof typeof PAPER): ReadonlyArray<string> {
  const own = [theme.brand, theme.accent].map((color) => oklch(color)!);
  const colors = own.map(({ l, c, h = 0 }) =>
    hex(mode === "light" ? Math.min(0.7, Math.max(0.45, l)) : Math.max(0.72, l), c, h),
  );
  // A gray has no hue to keep away from.
  const hues = own.filter(({ c }) => c > 0.04).map(({ h = 0 }) => h);
  while (colors.length < 6) {
    const away = (hue: number) => Math.min(...hues.map((used) => hueGap(hue, used)), 360);
    const next = Array.from({ length: 24 }, (_, at) => at * 15).reduce((best, hue) =>
      away(hue) > away(best) ? hue : best,
    );
    hues.push(next);
    // Alternating lightness keeps neighbors apart for people who see hues alike.
    const lift = colors.length % 2 === 0 ? 0.06 : -0.04;
    colors.push(hex((mode === "light" ? 0.58 : 0.76) + lift, 0.15, next));
  }
  return colors.map((color) => readable(color, PAPER[mode], 3));
}

/** White or near black, whichever reads better on the color. */
const textOn = (color: string) =>
  wcagContrast(color, WHITE) >= Math.min(4.5, wcagContrast(color, INK)) ? WHITE : INK;

/** A color to fill with: bright ones stay bright and take dark text, rather than turning brown. */
function filled(color: string): string {
  const deeper = readable(color, WHITE, 4.6);
  return oklch(color)!.l - oklch(deeper)!.l < 0.13 ? deeper : readable(color, textOn(color), 4.6);
}

function themeVariables(theme: UiTheme, mode: keyof typeof PAPER): string {
  const paper = PAPER[mode];
  const primary = filled(readable(theme.brand, paper, mode === "light" ? 3 : 4.5));
  const vivid = filled(theme.brand);
  const variables = {
    primary,
    "primary-foreground": textOn(primary),
    accent: readable(theme.brand, paper, 4.5),
    ring: primary,
    "set-1": primary,
    "set-2": readable(theme.accent, paper, 3),
    "set-vivid": vivid,
    "set-vivid-foreground": textOn(vivid),
    // Large figures on the vivid color, in the theme's other one.
    "set-vivid-pop": readable(theme.accent, vivid, 4.5),
    ...Object.fromEntries(
      chartColors(theme, mode).map((color, at) => [`chart-${at + 1}`, color] as const),
    ),
  };
  return Object.entries(variables)
    .map(([name, value]) => `--${name}:${value};`)
    .join("");
}

/** The style rules of the sets `markup` names and of those a reader can pick, and none of the rest. */
export function uiThemeCss(markup: string): string {
  const names = new Set<string>(UI_COLOR_CHOICES);
  for (const [, name = ""] of markup.matchAll(/\stheme\s*=\s*["']?([a-z]+)/gi)) names.add(name);
  const dark = ':root:is([data-appearance="dark"],[data-look="night"])';
  return [...names]
    .flatMap((name) => {
      const theme = Object.hasOwn(UI_THEMES, name) ? UI_THEMES[name] : undefined;
      if (theme === undefined) return [];
      const set = `[data-theme="${name}"]`;
      return [
        `${set}{${themeVariables(theme, "light")}}`,
        `${dark}${set},${dark} ${set}{${themeVariables(theme, "dark")}}`,
      ];
    })
    .join("");
}
