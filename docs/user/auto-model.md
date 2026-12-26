# Auto model routing

Pick **Auto** in the model picker and each prompt goes to a model that fits it, so a quick question does not use your most expensive one.

## Set it up

Open **Settings → Threads → Auto model** on web or desktop and choose a fallback model. Auto appears in the model picker on every client, phones included, once routing is set up on that environment.

You can also give each kind of task its own model:

| Kind    | What it covers                                |
| ------- | --------------------------------------------- |
| Quick   | Small questions and one-step changes          |
| Coding  | Everyday implementation and fixes             |
| Hard    | Debugging, design and other work needing care |
| Writing | Docs, messages and other prose                |

A kind without a model uses the fallback.

## What happens when you send

- K-code asks the [text generation model](./text-generation.md) which kind of task the prompt is, then sends it to that kind's model. The message shows the kind and model that were used.
- The fallback is used when the answer is unclear, the call fails or takes longer than 8 seconds, or the kind's model cannot run (signed out, turned off or out of usage). If the fallback cannot run either, the thread keeps its own model.
- A thread stays on its provider instance once it has started: Auto only picks among models on that instance.
- A message that steers a running turn keeps that turn's model.
- Picking a model by name turns Auto off for the thread.

Agents that start threads through K-code's MCP tools name a model themselves; Auto is not available there.
