# Oh My Pi

K-code runs [Oh My Pi](https://omp.sh) (`omp`) as its own provider, next to Codex and Claude. It
keeps Oh My Pi's models, extensions, skills, and native session history, and shows the usage limits
of the accounts it is signed in to.

## Set up

1. Install Oh My Pi on the machine that runs the K-code server. See [omp.sh](https://omp.sh).
2. Open **Settings → Providers**. Oh My Pi is already there and on; there is nothing to enable.
3. Choose **Sign in** and pick the model provider you pay for.

If `omp` is not on the server's `PATH`, set **Binary path** in the Oh My Pi provider settings.
The card shows the installed version and **Update now** when a newer one is available; it runs
`omp update` on that machine.

Existing Oh My Pi providers you added from the ACP Registry move to this provider automatically.
They keep their name, settings, and threads.

## Sign in

Oh My Pi signs in to each model service separately, and it stays usable as soon as one of them is
signed in. **Settings → Providers → Oh My Pi → Sign in** lists the common services first
(Claude Pro/Max, ChatGPT Plus/Pro, GitHub Copilot, Google, OpenRouter, xAI, DeepSeek); search to
find the rest. In a thread whose provider is not signed in, the notice above the composer opens the
same list.

Choose a service and K-code takes you through what it needs. **Sign in** always starts the way
that finishes on its own for where you are:

- **Device code** shows a code and a link. Approve on the service's page, from any device, and the
  panel finishes by itself: the status and models refresh without a click. GitHub Copilot, Kimi
  Code, xAI Grok (SuperGrok / X Premium+), Factory Droid, Muse Code and Kilo sign in this way, and
  so does ChatGPT Plus/Pro as **Codex, headless/device**. ChatGPT is one service with two ways in;
  the device code leads whenever your browser is not on the server's machine.
- **Browser sign-in** (Claude Pro/Max, ChatGPT's regular sign-in, Google Gemini and Antigravity,
  Devin, GitLab Duo, OpenRouter) redirects to a `localhost` address when it is done. That address
  only works on the machine that runs the sign-in, so how it finishes depends on where you are:
  - **Server and browser on one computer** (the desktop app's own server, or `npx t3` here): the
    server catches the redirect and the panel finishes by itself. This is the primary ChatGPT
    sign-in in that case.
  - **Desktop app connected to another environment** (an AgentBox workspace, an SSH or Tailscale
    host): the app opens a one-time listener on `127.0.0.1` at the redirect's port while the
    sign-in is running, accepts only the redirect path with the sign-in's own `state`, passes the
    full address to the environment, and closes. It lives at most 10 minutes. The page says "You
    can close this tab", and the panel finishes by itself. If another program already uses that
    port, the panel says so and you paste the address instead.
  - **Web or mobile app connected to a remote server**: nothing on the browser's side can catch the
    redirect. Copy the address the browser ended on (it may show an error page) and paste it into
    the field.
- **Other ways to sign in** under a service lists the remaining options, for example ChatGPT's
  localhost sign-in when the device code leads, or the device code when the localhost sign-in leads.
- **API key** takes the key in a hidden field. The service checks it before Oh My Pi stores it.

Services whose sign-in returns to an installed app (Z.AI's `zcode://` link, GitLab Duo Agent's
`vscode://` link) also finish by pasting the address.

### Use my local sign-ins

In the desktop app, when the environment is not this computer, **Settings → Providers → Oh My Pi**
also offers **Use my local sign-ins**. It reads the sign-ins from this computer's own Oh My Pi
(`omp auth export`), lists the services that would be copied, and asks you to confirm. The warning
is real: it copies your API keys and sign-in tokens, so anyone who can use that environment can use
those accounts. Copy them only to a server you control.

On confirm the app sends them over the connection it already has to the environment (this needs the
**Manage providers** permission), which runs `omp auth import -` for that Oh My Pi instance. K-code
does not log or keep them, on either side, and they stay on this computer too. Status and models
refresh when it is done. If Oh My Pi is not installed on this computer, the panel says so instead.
The web and mobile apps do not offer this, since they cannot run Oh My Pi locally.

Oh My Pi can hold several accounts for the same service. **Signed-in accounts** lists each service
with its accounts under it: **Add account** signs in another one, and **Sign out** beside an account
removes only that account's stored credential. With several accounts, **In use** marks the one Oh My
Pi uses first, and **Sign out all** removes them all. If an environment variable still provides a
key after signing out, the panel says so. Cancel stops a sign-in at any point. Models appear in the
picker as soon as a sign-in finishes, grouped by the service that provides them.

The sign-in runs on the environment that hosts Oh My Pi, so it works from the web, desktop, and
mobile apps.

## The Oh My Pi menu

When a thread or draft uses Oh My Pi, an **Oh My Pi** button sits beside the model picker. Each entry
opens its own window:

- **Accounts**: sign in and out, see every account's limits, and share sign-ins between machines.
- **Compact**: compact now or change when Oh My Pi compacts. See [Compaction](#compaction).
- **MCP servers**, **Skills**, **Tools** and **Plugins & extensions**: add, remove, turn on and off.
- **Models & roles**: the model behind each role. An arrow marks a role with a newer release of its
  model and switches it.
- **Agents**, **Advisor & memory** and **All settings**: the rest of Oh My Pi's configuration.

These are Oh My Pi's own settings on that machine, so your terminal uses them too. Changes apply to
new sessions.

## Use the same accounts on several machines

**Oh My Pi → Accounts → Sync between machines** lets your computers share one set of sign-ins. Copying
them does not work: services replace a sign-in's token each time it is renewed, so two copies log each
other out.

1. Connect both machines to K-code, and open the window from either one.
2. Choose the machine that keeps the sign-ins. Pick one that stays on, and an address the others can
   reach, such as its Tailscale address.
3. Select the other machines and choose **Share sign-ins**.

If both machines have the same account, the newest sign-in is kept. After that, sign in once on any of
them. When the host is off, the others keep working only until their current tokens expire, usually
within a few hours. Sessions that were already open keep their old sign-ins until you restart them.
**Disconnect** gives a machine its own sign-ins back; some may need a new sign-in.

Anyone with access to the host's token can use the accounts. K-code accepts private and Tailscale
addresses only.

## Accounts that lost their seat

When a team moves a Claude seat to another account, Oh My Pi stops using the old one for 7 days, even if
the seat comes back sooner. K-code keeps the account in every list, dimmed and marked **No seat**. When
its limits can be read again, K-code makes it available by itself. **Check again** does this right away.
Turn the automatic part off with **Reuse accounts when their seat returns** in the provider settings.

## Compaction

**Oh My Pi → Compact**, or the settings button on the **Context** row in Thread details, opens the
compaction window. **Compact now** offers Oh My Pi's methods and an optional focus. **Auto-compact** sets
the point where it happens: drag the marker along the model's context window, or type tokens or a
percentage. Set one point for all models, or one per model. The Context row marks the same point.

## What carries over

- **Plan**: choose **Modes → Plan mode** in the composer (or type `/plan`) to plan before any
  code changes; Oh My Pi's plan becomes a plan card you can implement. A banner shows while plan
  mode is on; untick it, type `/plan` again or dismiss the banner to go back to building.
- **Slash commands**: Oh My Pi's `/compact`, `/effort`, `/fast`, `/handoff`, `/review`, `/todo`
  and the rest it offers over ACP appear in the `/` menu. Terminal-only ones are covered by K-code's
  own `/plan`, `/new` (new thread), `/resume` (earlier sessions), `/clear` and `/btw`.
- **Questions** Oh My Pi asks appear in the composer, including multiple choice and custom
  answers.
- **Extensions**: turn Oh My Pi's extension sources on and off in the provider settings.
- **Native sessions**: **Resume session…** lists Oh My Pi's earlier sessions per project folder;
  **All projects** lists them from every folder and adds the project when you resume one. Sessions
  Oh My Pi never titled show their first message. Renaming a thread renames its Oh My Pi session, so
  `omp`'s own resume list matches. See [Native sessions](./providers-acp.md#native-sessions).
- **Subagents**: each agent of a parallel batch gets its own entry, status, usage, and transcript.
  Stop on an agent's row, pane, or card cancels only that agent; the rest of the batch and the
  turn keep running. K-code loads a small extension into Oh My Pi (`omp acp --extension`) for
  this.
- **Skills** appear in the `$` menu; selecting one runs `/skill:<name>`.
- **MCP servers**: threads get the MCP servers you set up in Oh My Pi (user, project, and plugin
  config), alongside K-code's own. To manage them, open the Oh My Pi card in **Settings →
  Providers** and click **Manage** under **MCP servers & skills**. From there you can add, remove,
  enable, disable, test, and authorize servers, and browse their resources and prompts. The
  **Skills** tab lists the skills Oh My Pi loads; it is read-only. Changes apply to new sessions.
  In a running thread, send `/mcp reload`. Typing `/mcp ` in the composer lists every `/mcp`
  subcommand, and the one you pick goes to the thread's Oh My Pi session.
- **Usage**: the card and Usage page show each signed-in account's limits. Token totals come from
  Oh My Pi's session logs.
- **Account per thread**: under **Usage limits** in Thread details, choose **Automatic** or one of
  the accounts for the model's provider, before the first message or later. The choice applies to
  the thread's next turn, and its limits show right away. Accounts that cannot be used now are
  listed last with the reason, and can be checked again. On mobile the same choice is in the
  thread settings. The web app shows only the part before the `@` unless **Settings → General →
  Show account emails** is on.
- **Context usage**: context usage refreshes about every two seconds while the agent works and
  shows right after you reopen a thread. Thread details and `/context` split it into system
  prompt, tools, instruction files, skills, and the conversation; before Oh My Pi 19.4.7 the
  system prompt is estimated and tools are grouped as **Tools and other**. The pinned account also
  updates during a turn.
- **Retries**: when Oh My Pi retries a failed model request on its own, the turn shows the retry
  with its attempt number and delay.

Approvals follow the thread's [permission mode](./permission-modes.md), as for other
[ACP agents](./providers-acp.md#permissions-and-terminals). Oh My Pi can write commit messages,
titles, and other text for K-code; pick it in **Settings → Providers**. Forking from an earlier turn
starts the fork from a summary of the thread, not from Oh My Pi's own session.
