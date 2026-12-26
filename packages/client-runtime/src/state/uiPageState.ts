import type { HtmlRenderUiState } from "@t3tools/shared/htmlRender";

/** A UI kit page's answers, kept while the app runs: a long thread unmounts pages scrolled away. */
export interface UiPageState {
  readonly state: HtmlRenderUiState | undefined;
  readonly sent: boolean;
}

const MAX_PAGES = 200;
const NOTHING: UiPageState = { state: undefined, sent: false };
const pages = new Map<string, UiPageState>();

/** `key` names the page: its environment and attachment. */
export const readUiPageState = (key: string): UiPageState => pages.get(key) ?? NOTHING;

export function saveUiPageState(key: string, change: Partial<UiPageState>): void {
  const next = { ...readUiPageState(key), ...change };
  pages.delete(key);
  pages.set(key, next);
  if (pages.size > MAX_PAGES) pages.delete(pages.keys().next().value!);
}
