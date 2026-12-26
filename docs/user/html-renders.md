# Visual replies, interactive pages and MCP apps

Agents can render self-contained HTML visuals (charts, diagrams, tables, image collages, mockups) and interactive MCP Apps inline in a thread on web, desktop, and mobile.

## Visual replies (HTML renders)

Ask an agent for a visual (e.g. "show this as a chart" or "make a collage of these screenshots"). The rendered page appears above the agent's reply, adapts to your light/dark theme, and runs sandboxed away from your K-code session.

- **Find in thread** searches the text saved when a visual is published. It jumps to the matching visual and outlines it. You cannot search visuals published before this version or on a server without the headless browser.
- **Local images**: Embedded when published so they stay intact even if the original files move or are deleted. Only threads with Full access can reference a local image by path; other threads embed it as a `data:` URI.
- **Preview browser**: Before publishing, agents verify their visual with K-code's bundled headless Chromium (~120 MB one-time download, shared with [remote browser tabs](./remote-access.md#browser-host-setup)).
- **Network restrictions**: Previews can load public CDN assets but block private/local-network IPs. If Clash/Mihomo fake-IP DNS causes CDN loads to fail, inline the resource, add the host to `fake-ip-filter`, or switch proxy DNS to `redir-host`.

## Interactive pages

For explanations, comparisons, workflows, calculators, simulations and small games, agents draw a page from K-code's own UI kit. Ask in your own words, for example "show this pipeline as a diagram", "compare these three storage classes with a size slider" or "make a small game that explains binary search".

- **Style**: The palette button in a page's corner picks a look (Clear, Glass, Blocks or Night) and a color set. Your choice applies to every kit page on that device. **Auto** gives each page back the colors its agent chose.
- **Diagrams**: Workflows, DAGs, state, entity and sequence diagrams are laid out for you, with icons and run states, and rearranged for a phone. Pick a step to trace what leads to it and what follows. Use **+** and **−** on a large one.
- **Answer on the page**: A form's button sends your answer to the thread as your message, once. Buttons for something risky must be held down. Such a page runs no script written by the agent, and it sends only when you press.
- **Motion** follows your system's reduced motion setting.

## Questions as a page

When Oh My Pi asks with a form, its questions appear as one page above the composer, with the pictures and layouts the agent drew. Pick, type and press **Submit**. **Show as list** switches to the plain list and keeps your answers. Other agents' own questions keep the list. When their options need seeing, they can draw a form in the thread instead, and its button sends your answer.

Agents do this on their own when you want to understand, compare or decide something. For ready-made patterns, copy the [`interactive-ui` skill](https://github.com/zt-hky/k-code/blob/main/skills/interactive-ui/SKILL.md) into `~/.agents/skills/` (Oh My Pi, Codex) or `~/.claude/skills/` (Claude Code).

## MCP apps

MCP servers supporting the [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) standard render interactive UIs directly below their tool calls (supported on Codex and Claude Code 2.1.301+ on up-to-date K-code servers).

- **Safety**: K-code asks before an MCP app runs non-read-only server tools, posts messages to the thread, opens links (mobile), or saves files. Navigating away from its own page stops the app.
- **Session requirement**: Apps remain viewable after a turn ends, but interacting with them requires the thread's agent session to be running.
- **Full screen**: Expand an app full screen and press `Esc` (or the corner button) to return to the thread.
