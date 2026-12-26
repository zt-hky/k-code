import type { ModManifest } from "@t3tools/contracts/mods";

export const manifest: ModManifest = {
  id: "bug-jump",
  name: "Bug jump",
  description: "Jump over bugs while an agent works. It pauses by itself when the agent needs you.",
  api: 1,
  slot: "panel",
};

/** Draws only while a round runs: opening the tab, pausing and losing all stop the frame loop. */
export const html = String.raw`<!doctype html>
<title>Bug jump</title>
<style>
:root{--bg:#f3f7fc;--ink:#16314d;--dim:#8aa0b8;--bug:#d0453f;--warn:#b8770d}
[data-theme=dark]{--bg:#000;--ink:#e2ecf6;--dim:#4d647c;--bug:#f07878;--warn:#e3aa48}
*{margin:0;box-sizing:border-box}html,body{height:100%}
body{background:var(--bg);color:var(--ink);font:600 14px/20px system-ui,sans-serif;display:grid;place-items:center;overflow:hidden}
main{width:100%;padding:12px;display:grid;gap:8px}
canvas{width:100%;display:block;touch-action:manipulation;border-radius:12px}
canvas:focus-visible{outline:2px solid #4aa8ff}
#row{display:flex;justify-content:space-between;font-variant-numeric:tabular-nums}
#best{color:var(--dim)}#row.call{color:var(--warn)}
</style>
<main><div id="row"><span id="score">0</span><span id="best"></span></div><canvas id="game" tabindex="0" role="img" aria-label="Bug jump. Space jumps."></canvas></main>
<script>
const W = 480, H = 200, GROUND = 168, canvas = document.getElementById("game"), pen = canvas.getContext("2d");
const row = document.getElementById("row"), scoreText = document.getElementById("score"), bestText = document.getElementById("best");
const pet = new Path2D("M20 2c9 0 14 7 14 14 0 7 5 9 5 13 0 4-4 4-5 1-1 5-7 5-8 0-1 5-11 5-12 0-1 5-7 5-8 0-1 3-5 3-5-1 0-4 5-6 5-13C6 9 11 2 20 2z");
let y, speed, bugs, score, wait, last = 0, frame = 0, mode = "ready";
const color = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const reset = () => { y = 0; speed = 0; bugs = []; score = 0; wait = 0.8; };
function draw() {
  pen.clearRect(0, 0, W, H);
  pen.strokeStyle = color("--dim"); pen.lineWidth = 2; pen.beginPath(); pen.moveTo(0, GROUND + 1); pen.lineTo(W, GROUND + 1); pen.stroke();
  pen.save(); pen.translate(44, GROUND - 34 - y); pen.fillStyle = "#4aa8ff"; pen.fill(pet);
  pen.fillStyle = "#10243a"; for (const x of [15, 26]) { pen.beginPath(); pen.arc(x, 15, 2.4, 0, 7); pen.fill(); } pen.restore();
  pen.fillStyle = pen.strokeStyle = color("--bug");
  for (const bug of bugs) {
    pen.beginPath(); pen.ellipse(bug.x, GROUND - bug.r, bug.r * 1.2, bug.r, 0, 0, 7); pen.fill(); pen.beginPath();
    for (const dx of [-0.8, 0, 0.8]) { pen.moveTo(bug.x + dx * bug.r, GROUND - bug.r); pen.lineTo(bug.x + dx * bug.r * 1.7, GROUND); } pen.stroke();
  }
  if (mode !== "play") {
    pen.fillStyle = color("--ink"); pen.beginPath();
    if (mode === "pause") { pen.rect(W / 2 - 14, 66, 9, 32); pen.rect(W / 2 + 5, 66, 9, 32); } else { pen.moveTo(W / 2 - 11, 64); pen.lineTo(W / 2 + 18, 82); pen.lineTo(W / 2 - 11, 100); }
    pen.fill();
  }
  scoreText.textContent = Math.floor(score);
  bestText.textContent = "\u2605 " + kcode.storage.get("best", 0);
}
function tick(now) {
  const dt = Math.min(0.04, (now - last) / 1000); last = now;
  speed -= 1500 * dt; y = Math.max(0, y + speed * dt); if (y === 0) speed = 0;
  score += dt * 10; wait -= dt;
  if (wait <= 0) { bugs.push({ x: W + 20, r: 9 + Math.random() * 7 }); wait = 0.75 + Math.random() * Math.max(0.5, 1.3 - score / 400); }
  const pace = 210 + score * 0.6;
  for (const bug of bugs) bug.x -= pace * dt;
  bugs = bugs.filter((bug) => bug.x > -30);
  if (bugs.some((bug) => Math.abs(bug.x - 64) < bug.r + 11 && y < bug.r * 1.7)) {
    mode = "over";
    if (score > kcode.storage.get("best", 0)) kcode.storage.set("best", Math.floor(score));
  }
  draw();
  frame = mode === "play" ? requestAnimationFrame(tick) : 0;
}
function pause() { if (mode === "play") { mode = "pause"; cancelAnimationFrame(frame); draw(); } }
function press() {
  if (mode === "play") { if (y === 0) speed = 540; return; }
  if (mode !== "pause") reset();
  mode = "play"; last = performance.now(); frame = requestAnimationFrame(tick);
}
canvas.addEventListener("pointerdown", press);
addEventListener("keydown", (event) => { if (event.key === " " || event.key === "ArrowUp") { event.preventDefault(); if (!event.repeat) press(); } else if (event.key === "Escape") pause(); });
addEventListener("blur", pause);
document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
kcode.on("status", (status) => { row.classList.toggle("call", status === "needsYou"); if (status === "needsYou") pause(); });
kcode.on("theme", () => { const scale = devicePixelRatio || 1; canvas.width = W * scale; canvas.height = H * scale; pen.setTransform(scale, 0, 0, scale, 0, 0); if (!bugs) reset(); draw(); });
</script>
`;
