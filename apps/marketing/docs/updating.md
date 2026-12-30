Update the desktop app and the server together. They must speak a compatible protocol.

## Desktop app

Click **Update** at the bottom of the sidebar, or open **Settings → About**. The button also updates servers and providers that are behind. Hover over it to see what it will update. Updates come from [GitHub Releases](https://github.com/zt-hky/k-code/releases).

## Server

On the machine that runs the server:

```bash
kcode update
```

It asks before it restarts the server. Add `--yes` in scripts. To pin a version, run `kcode update <version>`. For a [background service](/docs/features/background-service/) you can also choose **Update server** under **Settings → Environments**.

## Before a large upgrade

The first start of a new version may upgrade the database. This can take a while on a large one. Stop the server and back up `~/.t3/userdata` first if you may want to go back. Upgrading to 0.1.15 from 0.1.14 is such a case. See [Threads from older versions](/docs/thread-migration/).

## Providers

Open **Settings → Providers** and click **Update**, or **Update all**. Running chats keep their current CLI until they end. Turn on **Automatically update provider CLIs** under **Advanced** to install compatible updates when no agent is working.

## Continue threads after a restart

**Settings → Maintenance → Continue threads after restarts** is on by default. After an update, crash or reboot, active threads that support it resume. Threads that wait for your approval or answer, and archived, snoozed or settled threads, do not.

## Phones

K-code has no store listing for its phone app. A browser client is current as soon as the server is. If you built the app from source, build it again. See [Install](/docs/install/#mobile-app).

## If an update is refused

A server with an old background service can refuse an update from the app. Run the command that the message shows on the server machine. The [upstream update notes](https://github.com/zt-hky/k-code/blob/main/docs/user/updating.md#troubleshooting) cover the manual steps and the database backup.
