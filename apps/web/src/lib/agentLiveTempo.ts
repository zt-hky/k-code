/**
 * Paces the agent-live animations to the agent's own output: streamed characters and new
 * tool calls or thoughts raise the tempo, quiet stretches (a long command, a pause) settle it.
 * Rates change through `Animation.updatePlaybackRate`, which keeps each loop's position, so a
 * tempo change never makes a colour jump.
 */

const TICK_MILLIS = 500;
const CHARS_PER_UNIT = 4;
const UNITS_PER_NEW_ENTRY = 24;
const IDLE_RATE = 0.75;
// Loops are stepped, so a higher rate also draws more frames per second.
const MAX_RATE = 1.6;
/** Units per second at which the tempo doubles over idle; streaming prose runs about 40-80. */
const UNITS_FOR_DOUBLE = 60;
const SMOOTHING = 0.35;

let enabled = true;
let pending = 0;
let level = 0;
let appliedRate = 1;
let timer: number | undefined;
let observedKey: string | null = null;
let observedEntries = 0;
let observedChars = 0;

function isAgentLiveAnimation(animation: Animation): boolean {
  return (
    typeof CSSAnimation !== "undefined" &&
    animation instanceof CSSAnimation &&
    animation.animationName.startsWith("agent-live")
  );
}

function applyRate(rate: number) {
  appliedRate = rate;
  for (const animation of document.getAnimations()) {
    if (isAgentLiveAnimation(animation) && animation.playbackRate !== rate) {
      animation.updatePlaybackRate(rate);
    }
  }
}

function stopTimer() {
  window.clearInterval(timer);
  timer = undefined;
}

function tick() {
  const unitsPerSecond = pending / (TICK_MILLIS / 1000);
  pending = 0;
  level += (unitsPerSecond - level) * SMOOTHING;
  const rate = Math.min(MAX_RATE, IDLE_RATE + (level / UNITS_FOR_DOUBLE) * IDLE_RATE);
  // Re-applying an unchanged rate still reaches loops that mounted since the last tick.
  applyRate(Math.abs(rate - appliedRate) >= 0.04 ? Math.round(rate * 100) / 100 : appliedRate);
  if (level < 0.5) stopTimer();
}

function report(units: number) {
  if (!enabled || units <= 0 || typeof document === "undefined") return;
  pending += units;
  timer ??= window.setInterval(tick, TICK_MILLIS);
}

/**
 * Feeds one thread's running totals (timeline entries, characters of the newest entry);
 * only growth counts, so switching threads or a shrinking entry never reads as a burst.
 */
export function observeAgentActivity(key: string, entries: number, chars: number): void {
  if (key !== observedKey) {
    observedKey = key;
    observedEntries = entries;
    observedChars = chars;
    return;
  }
  const newEntries = Math.max(0, entries - observedEntries);
  const newChars = newEntries > 0 ? chars : Math.max(0, chars - observedChars);
  observedEntries = entries;
  observedChars = chars;
  report(newEntries * UNITS_PER_NEW_ENTRY + newChars / CHARS_PER_UNIT);
}

export function setAgentLiveTempoEnabled(next: boolean): void {
  if (enabled === next) return;
  enabled = next;
  if (next) return;
  stopTimer();
  pending = 0;
  level = 0;
  if (typeof document !== "undefined") applyRate(1);
}
