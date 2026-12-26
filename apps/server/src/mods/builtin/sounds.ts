import type { ModManifest } from "@t3tools/contracts/mods";

export const manifest: ModManifest = {
  id: "sounds",
  name: "Sounds",
  description: "A soft chime when the open thread finishes, needs you or fails.",
  api: 1,
  slot: "background",
};

export const html = String.raw`<!doctype html>
<title>Sounds</title>
<script>
const NOTES = { idle: [659, 988], needsYou: [784, 784, 1047], failed: [330, 247] };
let audio;
kcode.on("status", (status, before) => {
  const notes = NOTES[status];
  if (!notes || (status === "idle" && before !== "working")) return;
  audio = audio || new AudioContext();
  audio.resume().then(() => notes.forEach((frequency, index) => {
    const start = audio.currentTime + index * 0.14, tone = audio.createOscillator(), gain = audio.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.12, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
    tone.connect(gain).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.45);
  }));
});
</script>
`;
