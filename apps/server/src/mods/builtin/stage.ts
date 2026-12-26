import type { ModManifest } from "@t3tools/contracts/mods";

export const manifest: ModManifest = {
  id: "agent-stage",
  name: "Agent stage",
  description: "Watch the agents work: who reads, edits or runs, and who hands work to whom.",
  api: 1,
  slot: "panel",
  permissions: ["labels"],
};

/** The thread's agent walks to the station its step belongs to; subagents work at their own desks. */
export const html = String.raw`<!doctype html>
<title>Agent stage</title>
<style>
:root{--bg:#f3f7fc;--floor:#e3ecf6;--line:#b9cadd;--ink:#16314d;--dim:#5d7690;--lit:#1f7fe0;--card:#fff;--ok:#1d9a68;--bad:#d0453f;--warn:#b8770d}
[data-theme=dark]{--bg:#000;--floor:#0b1520;--line:#22384e;--ink:#e2ecf6;--dim:#8198b0;--lit:#4aa8ff;--card:#101d2a;--ok:#46c492;--bad:#f07878;--warn:#e3aa48}
*{box-sizing:border-box;margin:0}
html,body{height:100%}
body{background:var(--bg);color:var(--ink);font:12px/16px system-ui,sans-serif;overflow:hidden}
#scene{position:relative;height:100%;min-height:340px;overflow:hidden}
#floor{position:absolute;inset:9% 4% 5%;background:var(--floor);border-radius:28px}
#wires{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
#wires path{fill:none;stroke:var(--lit);stroke-width:1.5;stroke-dasharray:3 5;stroke-linecap:round;opacity:.7}
.place,.who{position:absolute;transform:translate(-50%,-50%)}
.place{width:76px;height:58px;color:var(--dim);transition:color .3s}
.place svg{width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}
.place.on{color:var(--lit)}
.desk{width:64px;height:44px;margin-top:27px}
.who{width:44px;height:44px;background:none;border:0;padding:0;color:inherit;font:inherit;transition:left .9s cubic-bezier(.5,.05,.3,1),top .9s cubic-bezier(.5,.05,.3,1),opacity .4s;z-index:2}
.who.main{width:58px;height:58px;z-index:3}
.who:focus-visible{outline:2px solid var(--lit);border-radius:12px}
.who svg{width:100%;height:100%;overflow:visible;display:block}
.who.idle,.who.done{opacity:.6}
.say{position:absolute;left:50%;bottom:calc(100% + 3px);translate:-50% 0;max-width:180px;width:max-content;padding:3px 8px;border-radius:9px;background:var(--card);color:var(--ink);box-shadow:0 0 0 1px var(--line);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.say:empty{display:none}.who:not(.main) .say{max-width:112px}
.tag{position:absolute;left:50%;top:calc(100% + 27px);translate:-50% 0;max-width:92px;width:max-content;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11px}
.mark{position:absolute;right:-7px;top:-5px;min-width:17px;height:17px;border-radius:9px;font-weight:700;font-size:11px;line-height:17px;text-align:center;color:#fff;background:var(--ok)}
.mark:empty{display:none}.waiting .mark{background:var(--warn)}.failed .mark{background:var(--bad)}
.parcel{position:absolute;width:15px;height:13px;margin:-7px;border-radius:3px;background:var(--lit);z-index:4}
.parcel:after{content:"";position:absolute;inset:0 6px;background:var(--bg);opacity:.75}
#more{position:absolute;right:7%;bottom:7%;color:var(--dim)}
@media(prefers-reduced-motion:reduce){.who,.place{transition:none}}
</style>
<div id="scene"><div id="floor"></div><svg id="wires" aria-hidden="true"></svg><div id="more"></div></div>
<script>
const PLACES = {
  explore: [20, 24, '<path d="M8 8h60v42H8zM8 29h60M16 8v21M24 11v18M33 8v21M45 12l5 17M16 29v21M28 33v17M38 29v21M52 32v18M60 29v21"/>'],
  edit: [50, 19, '<path d="M6 30h64M14 30v20M62 30v20M24 30l4-16 14 0 4 16M50 28l12-14 4 4-12 12-5 1z"/>'],
  run: [80, 24, '<path d="M10 6h56v34H10zM30 50h16M38 40v10M19 16l7 6-7 6M32 29h14"/>'],
  think: [50, 45, ''],
  you: [15, 47, '<path d="M8 44h60M18 44V30h40v14M38 8a7 7 0 1 1 0 14 7 7 0 0 1 0-14M26 30c2-6 22-6 24 0"/>'],
};
PLACES.write = PLACES.think; PLACES.work = PLACES.think; PLACES.delegate = PLACES.think;
const DESK = '<svg viewBox="0 0 64 44"><path d="M4 18h56v8H4zM11 26v14M53 26v14"/></svg>';
const COLORS = ["#f0885a", "#8a7bf0", "#39b58a", "#e06a9b", "#d9a52b", "#4bb3c9", "#9aa83a", "#c57ad8"];
const MAX = 8, scene = document.getElementById("scene"), wires = document.getElementById("wires");
const still = matchMedia("(prefers-reduced-motion:reduce)");
const nodes = new Map(), desks = [];
const at = (el, x, y) => { el.style.left = x + "%"; el.style.top = y + "%"; el.dataset.x = x; el.dataset.y = y; };
for (const id of ["explore", "edit", "run", "you"]) {
  const place = document.createElement("div");
  place.className = "place"; place.dataset.place = id;
  place.innerHTML = '<svg viewBox="0 0 76 58" aria-hidden="true">' + PLACES[id][2] + "</svg>";
  at(place, PLACES[id][0], PLACES[id][1]); scene.append(place);
}
const face = (status) => status === "failed" ? '<path d="m15 19 5 5m0-5-5 5m13-5 5 5m0-5-5 5" stroke="#10243a" stroke-width="2.2" stroke-linecap="round"/>'
  : status === "idle" || status === "done" ? '<path d="M14 22q3 3 6 0M28 22q3 3 6 0" stroke="#10243a" stroke-width="2.2" fill="none" stroke-linecap="round"/>'
  : '<circle cx="18" cy="22" r="2.7" fill="#10243a"/><circle cx="31" cy="22" r="2.7" fill="#10243a"/>';
const body = (main, color, status) => '<svg viewBox="0 0 48 48" aria-hidden="true">' + (main
  ? '<path fill="#4aa8ff" d="M24 5c10 0 15 7 15 15 0 7 5 9 5 14 0 4-4 4-5 1-1 5-7 5-9 0-1 6-11 6-12 0-2 5-8 5-9 0-1 3-5 3-5-1 0-5 5-7 5-14C9 12 14 5 24 5z"/>'
  : '<rect x="8" y="10" width="32" height="28" rx="11" fill="' + color + '"/><path d="M24 10V4M16 38v5M32 38v5" stroke="' + color + '" stroke-width="4" stroke-linecap="round"/>') + face(status) + "</svg>";
function node(agent, main, color) {
  let el = nodes.get(agent.id);
  if (!el) {
    el = document.createElement("button");
    el.innerHTML = '<span class="say"></span><span class="mark"></span><span class="art"></span><span class="tag"></span>';
    el.onclick = () => { if (!main) kcode.openAgent(agent.id).catch(() => {}); };
    nodes.set(agent.id, el); scene.append(el);
  }
  el.className = "who " + agent.status + (main ? " main" : "");
  el.setAttribute("aria-label", [agent.name, agent.status, agent.step].filter(Boolean).join(", "));
  const [say, mark, art, tag] = el.children;
  const look = agent.status + color;
  if (art.dataset.look !== look) { art.dataset.look = look; art.innerHTML = body(main, color, agent.status); }
  mark.textContent = { waiting: "?", done: "\u2713", failed: "!" }[agent.status] || "";
  say.textContent = agent.status === "working" ? agent.step || "" : "";
  tag.textContent = main ? "" : agent.name || "";
  return el;
}
function parcel(from, to) {
  if (still.matches || document.hidden) return;
  const el = document.createElement("div");
  el.className = "parcel"; scene.append(el);
  const point = (n, lift) => ({ left: n.dataset.x + "%", top: n.dataset.y - lift + "%" });
  const middle = { left: (+from.dataset.x + +to.dataset.x) / 2 + "%", top: Math.min(from.dataset.y, to.dataset.y) - 9 + "%" };
  el.animate([point(from, 0), middle, point(to, 0)], { duration: 1100, easing: "ease-in-out" }).finished.then(() => el.remove(), () => el.remove());
}
kcode.on("state", (state, previous) => {
  const [main, ...rest] = state.agents;
  const live = rest.filter((agent) => agent.status === "working" || agent.status === "waiting");
  const crew = [...live, ...rest.filter((agent) => !live.includes(agent)).reverse()].slice(0, MAX);
  const order = rest.filter((agent) => crew.includes(agent));
  document.getElementById("more").textContent = rest.length > MAX ? "+" + (rest.length - MAX) : "";
  const shown = new Set([main, ...order].filter(Boolean).map((agent) => agent.id));
  for (const [id, el] of nodes) if (!shown.has(id)) { el.remove(); nodes.delete(id); }
  while (desks.length > order.length) desks.pop().remove();
  while (desks.length < order.length) {
    const desk = document.createElement("div");
    desk.className = "place desk"; desk.innerHTML = DESK; scene.append(desk); desks.push(desk);
  }
  if (!main) { wires.innerHTML = ""; return; }
  const before = new Map((previous && previous.thread === state.thread ? previous.agents : []).map((agent) => [agent.id, agent.status]));
  const place = main.status === "waiting" ? "you" : main.activity || "think";
  for (const el of scene.querySelectorAll("[data-place]")) el.classList.toggle("on", el.dataset.place === place && main.status !== "idle");
  const hero = node(main, true, "");
  at(hero, PLACES[place][0], PLACES[place][1] + (PLACES[place][2] ? 11 : 0));
  const columns = Math.min(4, order.length), rows = Math.ceil(order.length / 4);
  order.forEach((agent, index) => {
    const row = Math.floor(index / 4), inRow = row === rows - 1 ? order.length - row * 4 : columns;
    const x = 50 + ((index % 4) - (inRow - 1) / 2) * 23, y = 66 + row * 17;
    const fresh = !nodes.has(agent.id);
    const el = node(agent, false, COLORS[index % COLORS.length]);
    at(desks[index], x, y); desks[index].classList.toggle("on", agent.status === "working"); at(el, x, y);
    if (previous && fresh && agent.status === "working") parcel(hero, el);
    if (before.get(agent.id) === "working" && agent.status === "done") parcel(el, hero);
  });
  const box = scene.getBoundingClientRect();
  wires.innerHTML = order.filter((agent) => agent.status === "working").map((agent) => {
    const end = nodes.get(agent.id), px = (n, axis, size) => (n.dataset[axis] / 100) * size;
    const x1 = px(hero, "x", box.width), y1 = px(hero, "y", box.height), x2 = px(end, "x", box.width), y2 = px(end, "y", box.height);
    return '<path d="M' + x1 + " " + y1 + "C" + x1 + " " + (y1 + y2) / 2 + " " + x2 + " " + (y1 + y2) / 2 + " " + x2 + " " + y2 + '"/>';
  }).join("");
});
let width = innerWidth;
addEventListener("resize", () => { if (width !== innerWidth) { width = innerWidth; wires.innerHTML = ""; } });
</script>
`;
