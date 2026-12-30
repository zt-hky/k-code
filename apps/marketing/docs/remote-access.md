Your agents run wherever the K-code **server** runs: a desktop, a home server, a VPS or an AgentBox workspace. Clients (browser, desktop app, mobile app) connect to it. Run the server where your code lives and drive it from anywhere.

Every method below ends with a **pairing link**: a one-time URL or QR code that authorizes one device. After pairing, the device reconnects on its own.

## Pair over a LAN or private network

On a desktop host, open **Settings → Sharing & access**, enable **Network access** and create a pairing link. Changing network access restarts the app.

On a command-line host, bind to the host's private address and print a link:

```bash
kcode serve --host <private-ip>
kcode pair               # fresh link for a running server
```

Scan the QR code, or paste the URL into **Add environment** in the receiving client. A loopback address such as `127.0.0.1` only reaches the device opening it.

## Tailscale HTTPS

Join both devices to the same tailnet. In the desktop app enable **Tailscale HTTPS** in **Settings → Sharing & access**. From the command line:

```bash
kcode serve --tailscale-serve      # at startup
kcode pair --tailscale             # for an already running server
```

The link uses an address like `https://machine.tailnet.ts.net/`. Remove the mapping with `tailscale serve --https=443 off`. If port 443 is taken, choose another with `--tailscale-serve-port`.

## Cloudflare tunnel (your own domain)

Put the server behind a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) and a [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/) application, then start it with:

```bash
T3CODE_CLOUDFLARE_ACCESS_TEAM_DOMAIN=<team>.cloudflareaccess.com \
T3CODE_CLOUDFLARE_ACCESS_AUD=<application audience tag> \
T3CODE_CLOUDFLARE_ACCESS_EMAILS=you@example.com \
kcode serve
```

After you sign in to Access, the browser receives a K-code session automatically. Only the listed emails (comma-separated) get one, even if the Access policy allows more. The desktop app can add the server as a remote environment: when Access asks for sign-in it opens the Cloudflare login in its own window, and **Settings → Environments** lists the sign-in with a **Sign out** button. The mobile app cannot pass Access yet; pair it over LAN or Tailscale instead. Never expose the server on a public address without Access or another authentication layer in front.

## Sign in with Google or OpenID Connect

Browsers can sign in with Google or any OpenID Connect provider. The sign-in page shows one button per provider next to the pairing token field. Pairing codes keep working.

Create `~/.t3/userdata/secrets/sso.json` on the host, then restart the server:

```json
{
  "providers": [
    {
      "type": "google",
      "clientFile": "google-client.json",
      "allowedEmails": ["you@gmail.com"]
    },
    {
      "type": "oidc",
      "id": "work",
      "label": "Work account",
      "issuer": "https://id.example.com",
      "clientId": "…",
      "clientSecret": "…",
      "allowedEmails": ["you@example.com"]
    }
  ]
}
```

- For Google, create an OAuth client of type **Web application**, download its JSON file and put it in the same folder.
- Register `https://<your domain>/api/auth/sso/<id>/callback` with the provider, once for each domain you use. The id of the Google provider is `google`.
- Only the listed emails can sign in, and the provider must report the email as verified. A signed-in browser gets the same access as a paired one.
- Keep both files readable by your user only (`chmod 600`). If a file is wrong, the server log says why and only pairing codes work.

## SSH

The desktop app can manage an SSH connection to another machine: it starts a server there, or reuses one already running with the default `~/.t3` home, and forwards the port. Add the host in **Settings → Environments**. The remote machine needs your provider CLIs installed.

## Phone access

Use any method above. Then open the pairing link in the phone's browser, or choose **Add environment** in the app you [built from source](/docs/install/#mobile-app) and scan the QR code. The phone must reach the server's address, so over the internet use Tailscale or a tunnel.

![The thread list on a phone](shots/mobile-list.png)

![A thread on a phone](shots/mobile-thread.png)

## Manage or revoke access

**Settings → Sharing & access** on the host lists pairing links and sessions and lets you revoke them. Revoke a device's session to remove its access. From the command line, `kcode auth --help` shows the management commands. Pass `--scope` to limit what a pairing link allows; without it, a link grants every permission.

Treat a pairing link like a password: a client with full access can run commands on the host.
