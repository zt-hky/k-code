# Pets

A pet is a small character that reacts to your agents. It thinks, reads, types and hands out work along with the open thread, calls you when you are needed, and naps when things stay quiet.

Turn on **Settings → Pets → Show a pet** and choose one below it. There is one pet at a time. Everything above the pet's own settings, such as size, belongs to you and not to the pet, so it stays when you switch. A pet's own settings, such as its color, show in the same place while it is chosen. All of this stays on this device.

- **Move it:** drag it. With the pet focused, the arrow keys move it too.
- **Resize it:** point at it and pull the button at its corner. The arrow keys work on that button too.
- **Everything else:** right-click it, or press Shift+F10, for its settings or to hide it.

## What it does while the agent works

- **Thought bubble:** the pet says what the agent thinks or does right now. Choose the tool's icon only, the icon with a few words, the icon with the tool's name and its arguments, or **Off**. K-code draws the bubble; the pet itself never reads your thread.
- **Work scenes:** the pet acts out the tool. It climbs a cabinet, digs through its drawers and carries a book home to read; it flies from paper to paper with a lens; it circles a globe for web pages; it crosses out and rewrites a file; it types in a small terminal, ticks off tests, draws branches for git, and sends out a paper plane for a subagent. All of it takes the pet's own colors and outline, and turns into pixels for a pixel pet.
- **Helpers:** each subagent at work gets a small helper of its own beside the pet. It appears, acts out the tool the subagent uses, brings the pet what it made when it is done, and leaves. Every pet has its own kinds, such as a star for a night fox or a carrot for a rabbit. When there are many, they line up in rows as for a class photo.
- **Roaming:** the pet goes to its work, near the files, the terminal or the row of an edit. It walks, hops and flies, and depending on the pet it takes a flying saucer, a rocket, a flying car, a hoverboard, a broom, a cloud or a balloon, or it vanishes and appears elsewhere. It picks one at random for each way. Outside K-code, or while another app is in front, it uses the edges of your screens. Choose **While the agent works** to stop its strolls when nothing happens, or **Stays in place**. Drag it and it stays there for a while, and that is its new home.
- **Breaks:** now and then it drinks a bubble tea, dances, reads, chases a firefly, swims with a ring or jumps into a pool. When a run takes long it gets tired and needs a coffee.
- **Transforms:** a pet that has outfits appears in one at random and changes it every few minutes. While the agent works it picks one that fits the tool: a detective's hat for a search, a hard hat for the terminal, or a new body. Codex pets and the built-in pixel pets keep their usual look.

The pet mostly works at its place and goes out about once a minute while the agent works, less often when nothing happens. It keeps a look for a few minutes. **Liveliness** sets how often all of this happens: **Calm** for less, **Lively** for a pet that hardly sits still. It stays put when that is **Still** or your system reduces motion.

## Frames to stay in

Right-click the pet and choose **Roaming frames…** to say where it may be. Drag on an empty place to draw a frame, up to eight on each screen. Over your other apps, all screens show the editor at once. Move a frame by dragging it, resize it at its edges and corners, and remove it with its **×**. With a frame focused, the arrow keys move it, Shift with the arrow keys resizes it, and Delete removes it. **Done** or Escape closes the editor.

The pet stays in its frames, warps from one to another, and settles in another spot after each trip. Drag it and it stays where you put it until the next one. Without frames it may go anywhere on all your screens and comes back to its place.

Each set of screens has frames and a place of its own. Unplug a monitor and the pet uses those for the screens that are left; plug it in again and the earlier ones are back. A set K-code has not seen before starts without frames; those drawn before K-code told sets apart still count where their screen is there.

The frames inside K-code are apart from those on your screens and follow the size of the window.

## Over your other apps

In the desktop app the pet has a small window of its own that stays above your other apps, also while K-code is minimized. It can stand on the Dock or the taskbar too. Right-click it and choose **Show K-code** to come back, or turn off **Outside the window** to keep it inside K-code.

On Linux with Wayland and in a browser, the pet stays inside K-code. Pets do not run in the phone apps.

## Make a pet with a prompt

Under **Settings → Pets → Make your own**, say what the pet looks like and how it behaves, then choose **Create in a new thread**. An agent draws it and puts it in your mods folder. When it is done, open Settings → Pets again and pick it.

To change a pet you made, name it and say what to change. **Copy prompt** gives you the same instructions for an agent elsewhere.

## Add a Codex pet

Pets made for Codex work as they are. Put the pet's folder, with its `pet.json` and its `spritesheet.webp` or `.png`, in the mods folder, `~/.t3/userdata/mods` by default, and open Settings → Pets again. The folder's name may use only a-z, 0-9 and hyphens. Pets whose sheet has the 16 extra looks watch your pointer.

## Make one by hand

A pet is a [mod](./mods.md#make-your-own) with `"pet": true` in its `mod.json`. It has the slot `overlay` and asks for no `permissions`.

An `icon.svg`, `icon.webp` or `icon.png` of up to 32 KB beside it shows in the list. K-code draws the pet's work scenes in the colors of that icon. To choose them yourself, add `"look": { "ink": "#2f2a38", "main": "#8fd47a", "pop": "#ffd65c" }` to `mod.json` or `pet.json`: the outline, the main color and the accent. An SVG icon with `shape-rendering="crispEdges"` makes them pixel art.

A `helper.svg`, `helper.webp` or `helper.png` of up to 32 KB is what stands for a subagent: four square pictures in a row, at rest, taking a step, and two at work. Each further row is another character, and K-code gives every subagent a different one while there are enough. Without it the pet gets a small robot in its colors.

`travel` in `mod.json` or `pet.json` says how the pet gets about, such as `"travel": { "by": ["walk", "fly", "warp", "ufo"], "warp": "tech" }`. `by` takes `walk`, `hop`, `fly`, `warp`, `ufo`, `rocket`, `car`, `board`, `broom`, `cloud` and `balloon`; `warp` is `puff`, `magic` or `tech`. K-code draws the vehicles and the warp, so the page needs nothing for them.

`kcode.pet(element, { show, acts, antics, also, forms, transform })` gives the page its life. K-code decides what the pet does and handles dragging, naps and petting; your page draws it.

```html
<!doctype html>
<style>
  #pet {
    font-size: 48px;
    border: 0;
    background: none;
  }
</style>
<button id="pet" aria-label="Cat">🐱</button>
<script>
  const pet = document.getElementById("pet");
  const faces = { sleep: "😴", think: "🤔", needsYou: "🙋", failed: "🙀", done: "🎉", yawn: "🥱" };
  kcode.pet(pet, {
    show: (act) => (pet.textContent = faces[act] ?? "🐱"),
    antics: ["yawn"],
  });
</script>
```

| Act                                                            | When                                        |
| -------------------------------------------------------------- | ------------------------------------------- |
| `idle`, `sleep`                                                | Nothing happens, or nothing did for a while |
| `think`, `explore`, `edit`, `write`, `run`, `delegate`, `work` | The agent works                             |
| `needsYou`, `failed`, `done`                                   | The turn waits for you, failed or finished  |
| `petted`, `drag`, `dragLeft`, `dragRight`                      | You click or carry it                       |
| Your own `antics`                                              | Now and then while idle                     |

More acts are optional. List those you draw in `also`, and the pet shows them instead of the plain ones:

| Optional act                                                        | Instead of                                               |
| ------------------------------------------------------------------- | -------------------------------------------------------- |
| `read`, `search`, `web`, `edit`, `terminal`, `test`, `git`, `agent` | `explore`, `edit`, `run` and `delegate`, for that tool   |
| `walk`, `fly`, `climb`, `jump`                                      | `dragLeft` and `dragRight`, turned on its side on a wall |
| `ride`                                                              | Sitting still in a vehicle or in the water               |

K-code moves the pet; the page only draws how. `kcode.motion` says where it heads: `{ gait, facing, up, carrying, ride }`. `ride` names the vehicle, or `ring` or `pool` when it swims.

`forms` names what the pet turns into for a tool, an activity or a ride, such as `{ terminal: ["robot", "hacker"], web: "astronaut", pool: "swimmer" }`. It wears one of them at random from the start and another after a while; while the agent works, one of the tool's. K-code picks the moment, covers the change with a puff of smoke, sets `data-form` on the page's `<html>` and calls `transform(form)`, with `""` for its usual self.

For a sprite sheet, pass `acts` with frames and times, such as `{ idle: { frames: [0, 1, 2], ms: [200, 120, 400], rest: 3000 } }`. `show(act, frame)` then runs for each frame.
