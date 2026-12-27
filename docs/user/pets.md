# Pets

A pet is a small character that reacts to your agents. It thinks, reads, types and hands out work along with the open thread, calls you when you are needed, and naps when things stay quiet.

Turn on **Settings → Pets → Show a pet** and choose one below it. There is one pet at a time. Size, liveliness and naps belong to you, not to the pet, so they stay when you switch. A pet's own settings, such as its color, show in the same place while it is chosen. All of this stays on this device.

- **Move it:** drag it. With the pet focused, the arrow keys move it too.
- **Resize it:** point at it and pull the button at its corner. The arrow keys work on that button too.
- **Everything else:** right-click it, or press Shift+F10, for its settings or to hide it.

## Over your other apps

In the desktop app the pet has a small window of its own that stays above your other apps, also while K-code is minimized. Right-click it and choose **Show K-code** to come back, or turn off **Outside the window** to keep it inside K-code.

On Linux with Wayland and in a browser, the pet stays inside K-code. Pets do not run in the phone apps.

## Make a pet with a prompt

Under **Settings → Pets → Make your own**, say what the pet looks like and how it behaves, then choose **Create in a new thread**. An agent draws it and puts it in your mods folder. When it is done, open Settings → Pets again and pick it.

To change a pet you made, name it and say what to change. **Copy prompt** gives you the same instructions for an agent elsewhere.

## Add a Codex pet

Pets made for Codex work as they are. Put the pet's folder, with its `pet.json` and its `spritesheet.webp` or `.png`, in the mods folder, `~/.t3/userdata/mods` by default, and open Settings → Pets again. The folder's name may use only a-z, 0-9 and hyphens. Pets whose sheet has the 16 extra looks watch your pointer.

## Make one by hand

A pet is a [mod](./mods.md#make-your-own) with `"pet": true` in its `mod.json`. It has the slot `overlay` and asks for no `permissions`.

An `icon.svg`, `icon.webp` or `icon.png` of up to 32 KB beside it shows in the list.

`kcode.pet(element, { show, acts, antics })` gives the page its life. K-code decides what the pet does and handles dragging, naps and petting; your page draws it.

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

For a sprite sheet, pass `acts` with frames and times, such as `{ idle: { frames: [0, 1, 2], ms: [200, 120, 400], rest: 3000 } }`. `show(act, frame)` then runs for each frame.
