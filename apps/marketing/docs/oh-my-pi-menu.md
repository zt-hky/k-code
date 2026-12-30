When a thread or draft uses [Oh My Pi](/docs/providers/oh-my-pi/), an **Oh My Pi** button sits beside the model picker. Each entry opens its own window.

- **Accounts**: sign in and out, see every account's limits and share sign-ins between machines.
- **Compact**: compact now, or change when Oh My Pi compacts.
- **MCP servers**, **Skills**, **Tools** and **Plugins & extensions**: add, remove, turn on and off.
- **Models & roles**: the model behind each role. An arrow marks a role whose model has a newer release, and switches it.
- **Agents**, **Advisor & memory** and **All settings**: the rest of Oh My Pi's configuration.

These are Oh My Pi's own settings on the server machine, so your terminal uses them too. Changes apply to new sessions.

## Accounts

Oh My Pi can hold several accounts for one service. **Add account** signs in another one. **Sign out** beside an account removes only that account. **In use** marks the one Oh My Pi uses first.

To choose the account for a thread, open **Usage limits** in the thread details and pick **Automatic** or one account. You can do this before the first message or later. The choice applies to the next turn, and the account's limits show right away. On mobile the same choice is in the thread settings.

## Sync between machines

**Oh My Pi → Accounts → Sync between machines** lets your computers share one set of sign-ins. Copying sign-ins does not work, because services replace the token each time they renew it.

1. Connect both machines to K-code and open the window from either one.
2. Choose the machine that keeps the sign-ins. Pick one that stays on, with an address the others can reach, such as its Tailscale address.
3. Select the other machines and choose **Share sign-ins**.

If both machines have the same account, the newest sign-in wins. When the host is off, the others work only until their current tokens expire, usually within a few hours. Sessions that were already open keep their old sign-ins until you restart them. **Disconnect** gives a machine its own sign-ins back. Some may need a new sign-in.

Anyone with access to the host's token can use the accounts. K-code accepts private and Tailscale addresses only. Every machine needs K-code 0.1.15 or later.

## Compaction

Open **Oh My Pi → Compact**, or the settings button on the **Context** row in the thread details.

- **Compact now** offers Oh My Pi's methods and an optional focus.
- **Auto-compact** sets the point where compaction happens. Drag the marker along the model's context window, or type tokens or a percentage.
- Set one point for all models, or one per model. The **Context** row marks the same point.

![The context window with the compaction marker](shots/context.png)

## Limits

**Usage → Limits** lists every account's windows, pace markers and reset times. The thread details name the account in use, also on **Auto**, and you choose which limits to show. See [Usage and limits](/docs/features/usage/).

When a team moves a Claude seat to another account, Oh My Pi stops using the old one for 7 days. K-code keeps that account in every list, dimmed and marked **No seat**. It comes back by itself when its limits can be read again. **Check again** does this right away. To turn the automatic part off, clear **Reuse accounts when their seat returns** in the provider settings.
