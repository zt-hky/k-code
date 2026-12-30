## Is K-code an agent?

No. K-code is the interface. The agent is Claude Code, Codex, Oh My Pi or another CLI that you install. K-code starts it, shows what it does and handles approvals. You need at least one installed and signed in.

## How is K-code different from T3 Code?

K-code is an unofficial fork of T3 Code. It adds Oh My Pi as a first-class provider, Agent Hub with per-agent Stop, full transcript mode, a board, mods, Web Push and its own releases. Credit for the original goes to the T3 Code authors.

## How much does it cost?

K-code is free and MIT licensed. You pay your model providers as you do now.

## Can I use my Claude Code or ChatGPT subscription?

Yes, through the matching provider, signed in on the server machine.

## Can I use an API key or OpenRouter?

Yes. Add another provider instance under **Settings → Providers** with its own environment variables and endpoint. See [Claude](/docs/providers/claude/).

## Can I use several accounts for one provider?

Yes. Add one provider instance per account. Oh My Pi can also hold several accounts inside one instance. See [Oh My Pi menu](/docs/features/oh-my-pi-menu/).

## Does my code go to K-code servers?

No. Code and prompts go from your server to the provider you chose.

K-code does send usage events with hashed IDs, provider and model names, token counts and timings. They go to the T3 Code project's ingest service. To turn this off, choose **Off** under **Settings → General → Privacy & telemetry**, or set `T3CODE_TELEMETRY_ENABLED=false`. See [Usage data and telemetry](/docs/telemetry/).

## How do I use K-code remotely?

Run the server where your code is and pair other devices with it over LAN, Tailscale, Cloudflare or SSH. See [Remote access](/docs/features/remote-access/).

## How do I use K-code on my phone?

Open your server's web address in the phone's browser and pair it. Add it to the Home Screen to get [Web Push](/docs/features/web-notifications/) on iPhone. K-code has no App Store or Google Play listing. You can build the phone app [from source](/docs/install/#mobile-app).

## Does it work on Windows, macOS and Linux?

Yes. There is a desktop app and a server for all three. See [Install](/docs/install/).

## Is there voice input?

Yes. See [Voice input](/docs/features/voice-input/).

## Worktrees fill my disk. How do I clean them up?

Turn on automatic cleanup under **Settings → Worktrees → Cleanup**. See [Project settings](/docs/features/project-settings/).

## Where do I report bugs?

In [GitHub issues](https://github.com/zt-hky/k-code/issues).
