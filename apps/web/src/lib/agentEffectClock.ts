const FRAME_MS = 50;
const RESCAN_FRAMES = 20;

const clocks = new WeakMap<Document, () => void>();

/**
 * Moves every endless agent effect of a document on one 20 fps clock. Left alone, each effect draws
 * at the screen's rate, and because they run out of step the window is composited on every refresh,
 * up to 120 times a second, for as long as an agent works.
 */
export function runAgentEffectClock(ownerDocument: Document): void {
  const running = clocks.get(ownerDocument);
  if (running) return running();
  const view = ownerDocument.defaultView;
  if (!view || typeof ownerDocument.getAnimations !== "function") return;

  const effects = new Set<Animation>();
  let timer = 0;
  let drawnAt = 0;
  let framesToScan = 0;

  // CSS keeps deciding which effects run: off-screen ones, for example, are paused there.
  const scan = () => {
    framesToScan = RESCAN_FRAMES;
    effects.clear();
    for (const animation of ownerDocument.getAnimations()) {
      if (!(animation instanceof view.CSSAnimation)) continue;
      if (!animation.animationName.startsWith("agent-live")) continue;
      const effect = animation.effect;
      if (!(effect instanceof view.KeyframeEffect) || effect.target === null) continue;
      if (effect.getTiming().iterations !== Infinity) continue;
      const style = view.getComputedStyle(effect.target, effect.pseudoElement);
      if (!style.animationPlayState.includes("running")) continue;
      if (animation.playState === "running") animation.pause();
      effects.add(animation);
    }
  };

  const draw = () => {
    const now = view.performance.now();
    const passed = now - drawnAt;
    drawnAt = now;
    if (framesToScan === 0) scan();
    framesToScan -= 1;
    for (const effect of effects) {
      // An effect whose element is gone has no time left to move.
      if (typeof effect.currentTime === "number") effect.currentTime += passed;
    }
    timer =
      effects.size > 0 && ownerDocument.visibilityState === "visible"
        ? view.setTimeout(draw, FRAME_MS)
        : 0;
  };

  const wake = () => {
    framesToScan = 0;
    if (timer !== 0) return;
    drawnAt = view.performance.now();
    timer = view.setTimeout(draw, 0);
  };
  clocks.set(ownerDocument, wake);
  ownerDocument.addEventListener("visibilitychange", wake);
  ownerDocument.addEventListener("animationstart", (event) => {
    if (event.animationName.startsWith("agent-live")) wake();
  });
  wake();
}
