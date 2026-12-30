A layout sets which panels are open around the chat. Switch layouts from the **Layouts** button in the header of the web or desktop app.

## Built-in layouts

| Layout      | Sidebar | Right panel | Terminal | Status bar |
| ----------- | ------- | ----------- | -------- | ---------- |
| **Focus**   | Hidden  | Closed      | Closed   | Hidden     |
| **Review**  | Hidden  | Diff        | Closed   | Shown      |
| **Cockpit** | Shown   | Diff        | Open     | Shown      |

### Focus

![The Focus layout with only the chat](shots/layout-focus.png)

### Review

![The Review layout with the chat and the diff](shots/layout-review.png)

### Cockpit

![The Cockpit layout with sidebar, diff and terminal](shots/layout-cockpit.png)

## Shortcuts

`Ctrl+Shift+1`, `2` and `3` pick Focus, Review and Cockpit. `Ctrl+Shift+4` to `6` pick your first three saved layouts. It is `Ctrl` on macOS too. Change them in [Keybindings](/docs/features/keybindings/).

When you pick a layout, it arranges the current thread. Each other thread gets the layout's panels the first time you visit it. After that you can move panels by hand.

## Saved layouts

Arrange the panels as you like, then choose **Layouts → Save current layout…**. A panel that needs a specific file or target is saved as closed. **Delete** removes a saved layout. **Stop using layout** turns layouts off and leaves the panels as they are.

## Status bar

The status bar sits under the chat. Turn it on or off with **Layouts → Status bar**, and pick its items under **Status bar items**:

- **Branch and changes**: click it to open the diff.
- **Pull request**, with the state of its checks.
- **Context used**.
- **Run time and tokens**.
- **Thread cost**.
- **Running agents**.
- **Environment**.
