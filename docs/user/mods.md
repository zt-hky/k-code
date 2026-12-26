# Mods

A mod is a small page that lives inside K-code and reacts to your agents. Turn mods on and off in **Settings → Mods**.

K-code comes with four:

- **Agent stage** shows the open thread's agents at work. The thread's own agent walks to the shelf when it reads, to the bench when it edits and to the screen when it runs a command. Each subagent gets a desk, and a parcel travels when work is handed over or comes back. Select a subagent to open its thread.
- **Bug jump** is a one-button game. It pauses by itself when the agent needs you.
- **Pet** is a small octopus that floats over the app. Drag it by the handle that shows when you point at it, or focus the handle and use the arrow keys.
- **Sounds** plays a soft chime when the open thread finishes, needs you or fails.

Agent stage and Bug jump open as a **Mods** tab beside the chat. Choose **Open mods** in the command palette. Mods run on web and desktop, not in the phone apps.

If a mod gets in the way, turn on **Pause all mods**. It stops them and remembers which were on.

## Make your own

The easy way is to ask an agent. **Settings → Mods → Copy prompt** copies the whole API as a prompt; paste it in a thread and say what you want.

By hand, make a folder in the mods folder shown on that page, `~/.t3/userdata/mods` by default. The folder's name is the mod's `id`. Put two files in it:

`mod.json`

```json
{
  "id": "hello",
  "name": "Hello",
  "api": 1,
  "slot": "overlay",
  "permissions": [],
  "width": 120,
  "height": 40
}
```

`index.html`

```html
<!doctype html>
<body>
  <script>
    kcode.on("state", (state) => {
      document.body.textContent = state.status + ", " + state.steps + " steps";
    });
  </script>
</body>
```

Choose **Reload** in Settings → Mods, then turn it on. Edit the page and reload again to see the change.

| `slot`       | Where it shows                                                |
| ------------ | ------------------------------------------------------------- |
| `panel`      | In the Mods tab beside the chat                               |
| `overlay`    | Over the app, `width` by `height` pixels, from 24 to 640 each |
| `background` | Nowhere, for sounds                                           |

### `window.kcode`

- `kcode.on("state", (state, previous) => {})` runs at once and on every change.
- `kcode.on("status", (status, previous) => {})` runs when the open thread becomes `idle`, `working`, `needsYou` or `failed`.
- `kcode.on("theme", ({ appearance, locale }) => {})` runs at once and when the theme changes.
- `kcode.storage.get(key, fallback)` and `kcode.storage.set(key, value)` keep up to 64 KB of JSON on this device.
- `kcode.insert(text)` puts text in the message box and never sends it. Needs `"composer"` in `permissions`.
- `kcode.openAgent(id)` opens a subagent's thread.

`state` holds `status`, `steps`, `startedAt`, `thread` and `agents`. The first agent is the thread's own; the rest are its subagents. Each has `id`, `parentId`, `status` and `activity`: `think`, `explore`, `edit`, `run`, `delegate`, `write` or `work`. With `"labels"` in `permissions` an agent also has a `name` and its current `step`.

## What a mod can and cannot do

A mod runs in a sandbox. It cannot make network requests, load files, or read K-code's page, your messages or your code. It sees which agents work and at what kind of step, plus names and step texts if you turn on a mod that asks for them. If a new version of a mod asks for more, it stays off until you turn it on again.

One gap remains: a page can send itself to a web address, which could carry what it saw. K-code stops a mod that does this, but only after the fact. Give a mod names and steps only if you trust who wrote it, or have read its page.
