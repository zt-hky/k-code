K-code 0.1.15 catches up with T3 Code main as of December 25 and adds new features of its own. This page lists the main changes. The [changelog](/docs/changelog/) has the full list.

![A pet settings page with the pets you can pick](shots/pets-settings.png)

## Before you upgrade

- The first start upgrades the database. This can take a while on a large one. Back up `~/.t3/userdata` first if you may want to go back to 0.1.14.
- Update the desktop app and the server together.
- Account sync for Oh My Pi needs 0.1.15 on every machine.
- K-code's own switch for Oh My Pi auto-compaction is gone. Oh My Pi's setting decides now.
- Agent effect palettes became single colors. Saved choices move to the nearest current option.

## Oh My Pi

- [A menu beside the model picker](/docs/features/oh-my-pi-menu/) opens accounts, compaction, MCP servers, skills, tools, plugins, models, agents and every other setting.
- You can [pick the account before the first message](/docs/features/oh-my-pi-menu/#accounts). Its limits show right away.
- [One set of sign-ins](/docs/features/oh-my-pi-menu/#sync-between-machines) can serve all your machines.
- You can [set where Oh My Pi compacts](/docs/features/oh-my-pi-menu/#compaction) by dragging a marker along the context window.
- [Accounts that lost their seat](/docs/features/oh-my-pi-menu/#limits) stay in the list and come back when the seat returns.

## See what a run costs

- The composer shows running time and tokens while a turn runs. Click it for time, tokens and cost per agent and subagent. Agents that finished before this version show only their total.
- [Usage and limits](/docs/features/usage/) shows every account's windows, pace markers and reset times.
- Context use is one line in the thread details. Point at it for a breakdown, or click it for the full window.

## Work with agents

- [Auto model](/docs/features/auto-model/): pick **Auto** and each message goes to a model that fits it.
- [Reply styles](/docs/features/reply-styles/): draw what an agent did as Timeline, Cards, Trace or Classic.
- [Interactive pages](/docs/features/html-renders/): agents draw diagrams, comparisons, calculators and forms. Questions from Oh My Pi show as one page.
- [Board](/docs/features/board/): threads grouped by what they need next.
- [Agent Hub](/docs/features/agent-hub/) and phones show time and token figures per agent.

## Look and feel

- [Layouts and a status bar](/docs/features/layouts/): switch with one click or `Ctrl+Shift+1` to `6`.
- [Pets](/docs/features/pets/): a companion that acts out what your agents do.
- [Mods](/docs/features/mods/): small sandboxed pages that react to your agents. Agent stage, Bug jump and Sounds come with K-code.
- [Appearance](/docs/features/settings/): redesigned agent effects in one color that follows your theme.

## Remote access

- [Sign in with Google or another OpenID Connect provider](/docs/features/remote-access/#sign-in-with-google-or-openid-connect) on your own server, limited to the email addresses you list.

## From T3 Code

- [GitHub Copilot](/docs/providers/copilot/) is a built-in provider. Claude Opus 5.6 and Sonnet 5.6 are in the model list.
- [Source control](/docs/features/source-control/) supports Bitbucket Data Center, and you can read and re-run Bitbucket Pipelines checks.
- Ctrl+Tab switches between recent threads, `/fork` forks from the last reply, and you can reorder queued messages.
- [Secrets](/docs/features/secrets/) in the composer, and masking of sensitive details during screen sharing.
- [MCP servers](/docs/features/tools/) start on demand and their sign-ins refresh in the background.
- Thread pop-outs open files, diffs and the terminal in their own window. Thread groups get icons and colors.
- The desktop app can keep agents running when you close it to the tray.
- The app now calls itself K-code everywhere. Commands, file names and settings keys keep their names.
