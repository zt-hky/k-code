A prompt link opens a draft with the prompt filled in. It never sends the message and never changes your permission mode, branch or worktree.

## Copy a link

- In the composer, open the command palette and choose **Copy prompt link**, or **Copy prompt link with repo and model**.
- On a sent message, click **Copy prompt link**.

The link can carry these parameters:

| Parameter  | Description                                                |
| ---------- | ---------------------------------------------------------- |
| `prompt`   | Draft text, up to 8,000 characters. Required without `pr`. |
| `repo`     | `owner/name` on GitHub, or a repository URL.               |
| `provider` | Provider ID, for example `codex`.                          |
| `model`    | Model ID or name for that provider.                        |
| `pr`       | `owner/name/123` on GitHub, or a pull request URL.         |

K-code strips invisible characters from a linked prompt and warns you if there were any.

## Where links point

Links that K-code copies point to `app.t3.codes`. That is the hosted web app of the T3 Code project. K-code does not run it, and it is not built from K-code. Check the address before you share a link, and do not put private text in one.

## Share a thread

**Copy thread** copies a link to the thread. Paste it into any composer to add the thread as a chip. Only someone connected to the machine that runs the thread can view it.
