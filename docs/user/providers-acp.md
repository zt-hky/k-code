# ACP providers

K-code can run any coding agent from the official [ACP Registry](https://agentclientprotocol.com/get-started/registry) or any local ACP-compatible command. Enable built-in providers such as Codex, Claude, Grok Build, OpenCode, Pi, [Oh My Pi](./providers-ohmypi.md), GitHub Copilot, and Antigravity directly in **Settings → Providers**.

K-code negotiates ACP v2 preview when supported and falls back to ACP v1 automatically. For `claude-agent-acp`, set `CLAUDE_AGENT_ACP_EXPERIMENTAL_V2=0` in the instance's environment overrides if you need ACP v1.

## Add an agent

- **From the ACP Registry**: Open **Settings → Providers → Add provider**, search under **More agents** for an agent compatible with your server, click **Choose**, then **Add provider**. K-code then opens its settings, where you sign in. Registry agents are third-party code—review an agent's source and license before adding it. On mobile, choose **Add provider → ACP Registry**; the agent is downloaded onto each environment you chose when you add it.
- **Local ACP command**: Choose **Add provider → Set up manually → Run a local command**, then enter the command, its literal arguments (one per row—no shell expansion; e.g., `dsh` with `--profile` and `acp`), and a display name. On mobile, choose **Add provider → Enter manually** and set **Agent source** to **Local command**.

## Installation and updates

Registry agents run on your K-code server (including when accessed remotely) and install under `<t3-home>/tools/<agent-id>/<version>/` with SHA-256 verification when provided. K-code checks for Registry updates in the background and installs them on the next provider refresh. Set **Executable override** to use your own local binary instead.

## Sign in

Open the agent's account section in **Settings → Providers** and click **Sign in** (choose an auth method if multiple are offered).

- **Browser sign-in**: Opens the auth URL on your device while the agent runs on the server.
- **Terminal sign-in**: Runs in an in-app terminal on the server (or uses a response field on mobile).
- **API keys**: Add required variables in the instance's **Environment variables**.

Credentials stay in the agent's own store; changing a shared login stops running threads for that agent on the server while keeping history.

### Oh My Pi

Oh My Pi is its own provider with a sign-in panel for its model services; see
[Oh My Pi](./providers-ohmypi.md#sign-in).

## Models, commands, and native sessions

- **Models & options**: Reported automatically by the agent in the model picker. Add unlisted model IDs under **Custom models**.
- **Commands & skills**: Agent slash commands appear under **Provider** in `/`; `$`-prefixed commands appear in the `$` skill menu.
- **K-code instructions**: ACP has no system prompt, so K-code adds its instructions to the first message of a thread, and again after the mode or model changes or the context is compacted. Turn off any kind you don't need in the agent's provider settings: interaction mode, K-code tools, runtime info, and pull request linking. With all four off, messages reach the agent exactly as you typed them. Agents without their own plan mode rely on the interaction mode instructions to stay read-only in Plan.
- **Native sessions**: When supported by the agent, choose **Resume session…** from a project's thread menu or the command palette to pick up one of the agent's earlier sessions in that folder, newest first. Opening a session that a K-code thread already uses switches to that thread instead of creating another, and adding a folder that already has sessions offers the same action in a toast. To import or delete sessions, select the agent in **Settings → Providers**, choose a project, and select **List sessions**. On mobile, open the agent in **Settings → Providers** and tap **Native sessions**.
- **Text generation**: Select an ACP model in **Settings → Threads → Text generation model** to generate titles, commit messages, and PR descriptions.

## Permissions and terminals

Registry agents enforce their own sandbox and approval rules (switchable via their mode picker in model options). When an agent asks for approval, K-code answers according to the thread's [permission mode](./permission-modes.md):

- **Supervised**: Shows approval requests in chat.
- **Auto-accept edits**: Auto-approves edits inside the thread's folders; asks for everything else.
- **Auto** and **Full access**: Approves automatically.

File reads and searches never wait for approval. Devin runs commands in K-code terminals; other agents run their own terminals and report output/exit status.

## Token usage

K-code records per-turn token usage from any ACP agent that returns standard `PromptResponse.usage` counters (leaving turns as unavailable when an agent omits `usage`). Older agents that report cumulative session totals instead of per-turn counters can inflate recorded turn totals until fixed upstream.

## Checkpoints

Checkpoint rollback restores workspace files as usual. Because ACP agents cannot rewind their own conversation, the next turn starts a fresh session with the kept conversation history.
