// Inky (apps/server/src/mods/builtin/pet.ts) sits on the `data-perch` edge nearest the middle of the window.
// Never move it from a scroll handler: browsers scroll on another thread, so it shakes a frame behind.
// Around a perch that sticks to the window, `data-inky-host` marks the sticky element that carries Inky.
import { gsap } from "gsap";

const INK =
  'stroke="#10243a" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"';
const BODY =
  '<path fill="var(--pet)" d="M42 18c15 0 23 11 23 23 0 11 8 14 8 21 0 6-6 6-8 1-2 8-11 8-14 0-2 9-16 9-18 0-3 8-12 8-14 0-2 5-8 5-8-1 0-7 8-10 8-21 0-12 8-23 23-23z"/>';
const EYES =
  '<circle cx="34" cy="42" r="3.6" fill="#10243a"/><circle cx="51" cy="42" r="3.6" fill="#10243a"/><circle cx="35.2" cy="40.8" r="1.2" fill="#fff"/><circle cx="52.2" cy="40.8" r="1.2" fill="#fff"/>';
const GRIN = `<path d="M30 43q4-6 8 0M47 43q4-6 8 0M35 50q7 7 14 0" ${INK}/>`;
const LOOKS = {
  idle: `${EYES}<path d="M37 50q5.5 4.5 11 0" ${INK}/>`,
  think: `<path d="M30 40l8 0M47 40l8 0" ${INK}/>`,
  explore: `${EYES}<circle cx="51" cy="42" r="9" fill="#fff" fill-opacity=".35" stroke="#10243a" stroke-width="2.4"/><path d="m58 49 8 8" ${INK}/>`,
  edit: `${EYES}<path d="m58 66 3-9 13-13 6 6-13 13z" fill="#ffd166" stroke="#10243a" stroke-width="2" stroke-linejoin="round"/>`,
  run: `${EYES}<rect x="24" y="55" width="36" height="21" rx="3" fill="#10243a"/><path d="m30 61 4 4-4 4M38 70h9" stroke="#46c492" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
  delegate: `${EYES}<path d="M36 51q6 4 12 0" ${INK}/><rect x="60" y="46" width="17" height="14" rx="2" fill="#f0b429" stroke="#10243a" stroke-width="2"/><path d="M68.5 46v14" stroke="#10243a" stroke-width="2"/>`,
  needsYou: `${EYES}<circle cx="42" cy="53" r="3.4" fill="#10243a"/><path d="M69 34V14" stroke="var(--pet)" stroke-width="8" stroke-linecap="round"/>`,
  done: `${GRIN}<g fill="#f0b429"><path d="m14 14 2 5 5 2-5 2-2 5-2-5-5-2 5-2zM70 8l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z"/></g>`,
  petted: `${GRIN}<path d="M70 22c-6-4-9-7-9-10.5a4.5 4.5 0 0 1 9-1.5 4.5 4.5 0 0 1 9 1.5c0 3.5-3 6.5-9 10.5z" fill="#ff7f9e"/>`,
} as const;
export type Look = keyof typeof LOOKS;

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
let button: HTMLButtonElement | undefined;
let perch: HTMLElement | undefined;
let travelling: gsap.core.Timeline | undefined;

export function act(look: Look, say?: string) {
  if (!button) return;
  button.firstElementChild!.innerHTML = `<svg viewBox="0 0 84 84" aria-hidden="true">${BODY}${LOOKS[look]}</svg>`;
  const bubble = button.querySelector<HTMLElement>(".inky-say")!;
  bubble.textContent = say ?? "";
  bubble.hidden = !say;
}

const doing = (el: HTMLElement | undefined) =>
  [(el?.dataset.look ?? "idle") as Look, el?.dataset.say] as const;

function nearest(perches: readonly HTMLElement[]) {
  let best: HTMLElement | undefined;
  let score = Infinity;
  for (const el of perches) {
    const { top } = el.getBoundingClientRect();
    if (top < 60 || top > innerHeight * 0.92) continue;
    // A small lead is not worth a trip, or Inky would hop back and forth between two perches.
    const distance = Math.abs(top - innerHeight * 0.42) - (el === perch ? 90 : 0);
    if (distance < score) [best, score] = [el, distance];
  }
  return best;
}

export function startInky(inky: HTMLButtonElement) {
  button = inky;
  const perches = [...document.querySelectorAll<HTMLElement>("[data-perch]")];
  const page = inky.parentElement!;

  /** Where Inky's coordinates start, in the window. */
  const origin = () =>
    (inky.parentElement === page
      ? document.documentElement
      : inky.parentElement!
    ).getBoundingClientRect();
  const spot = (el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    const zero = origin();
    const size = inky.offsetWidth;
    const x = box.left + box.width * Number(el.dataset.x ?? 0.8) - size / 2;
    return {
      x: Math.max(8, Math.min(x, document.documentElement.clientWidth - size - 8)) - zero.left,
      y: box.top - zero.top - size * 0.86,
    };
  };

  const settle = () => {
    const next = nearest(perches);
    if (!next || next === perch) return;
    const first = !perch;
    // The hero window rises into place on load; its edge is only right once it has arrived.
    const rising = first ? next.getAnimations() : [];
    if (rising.length > 0) {
      void Promise.allSettled(rising.map((a) => a.finished)).then(soon);
      return;
    }
    perch = next;
    travelling?.kill();
    const before = origin();
    const host = next.closest<HTMLElement>("[data-inky-host]") ?? page;
    if (host !== inky.parentElement) host.append(inky);
    const after = origin();
    const to = spot(next);
    inky.style.setProperty("--pet", next.dataset.pet ?? "#4aa8ff");
    inky.classList.add("here");
    if (first || calm) {
      gsap.set(inky, { ...to, rotation: 0 });
      act(...doing(next));
      return;
    }
    const x = Number(gsap.getProperty(inky, "x")) + before.left - after.left;
    let y = Number(gsap.getProperty(inky, "y")) + before.top - after.top;
    // From far away, swim in from just outside the window instead of crossing the whole page.
    const reach = innerHeight * 0.75;
    if (Math.abs(to.y - y) > reach) y = to.y + Math.sign(y - to.y) * reach;
    act("idle");
    travelling = gsap
      .timeline({ onComplete: () => act(...doing(perch)) })
      .fromTo(inky, { x }, { x: to.x, duration: 0.75, ease: "power1.inOut" })
      .fromTo(inky, { y }, { y: to.y, duration: 0.75, ease: "back.inOut(1.1)" }, 0)
      .to(inky, { rotation: gsap.utils.clamp(-16, 16, (to.x - x) / 30), duration: 0.3 }, 0)
      .to(inky, { rotation: 0, duration: 0.3 }, 0.45);
  };

  let queued = 0;
  const soon = () => {
    queued ||= requestAnimationFrame(() => {
      queued = 0;
      settle();
    });
  };
  // While the page flies by, Inky stays where it is and moves once the reader slows down.
  let still = 0;
  let last = { y: scrollY, t: performance.now() };
  addEventListener(
    "scroll",
    () => {
      const now = { y: scrollY, t: performance.now() };
      const speed = Math.abs(now.y - last.y) / Math.max(1, now.t - last.t);
      last = now;
      clearTimeout(still);
      if (speed < 0.4) soon();
      else still = window.setTimeout(soon, 120);
    },
    { passive: true },
  );
  // Images and folds above change where the perch is.
  new ResizeObserver(() => {
    if (perch && !travelling?.isActive()) gsap.set(inky, spot(perch));
    soon();
  }).observe(document.body);
  settle();

  inky.addEventListener("click", () => {
    act("petted");
    if (!calm)
      gsap.fromTo(
        inky.firstElementChild,
        { y: 0 },
        { y: -16, duration: 0.18, yoyo: true, repeat: 3, ease: "power2.out" },
      );
    setTimeout(() => act(...doing(perch)), 1400);
  });
}
