import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { OMP_ACCOUNT_AUTOMATIC, OMP_ACCOUNT_OPTION_ID } from "@t3tools/contracts/ompControl";
import type { AcpAdapterFlavor } from "@t3tools/provider-acp/server/adapter";
import * as Effect from "effect/Effect";
import * as EffectAcpErrors from "effect-acp/errors";

type AfterConfigured = NonNullable<AcpAdapterFlavor["afterSessionConfigured"]>;
type SessionUpdateFilter = NonNullable<AcpAdapterFlavor["ignoreSessionUpdate"]>;

/**
 * The account a model selection pins: its email or account id. Automatic, no option, and a model
 * with no upstream login to hold an account all mean none.
 */
export function readOmpAccountSelector(selection: ModelSelection): string | undefined {
  const value = selection.options?.find((option) => option.id === OMP_ACCOUNT_OPTION_ID)?.value;
  const upstreamSeparator = selection.model.indexOf("/");
  return typeof value === "string" && value !== OMP_ACCOUNT_AUTOMATIC && upstreamSeparator > 0
    ? value.replace(/\s+/g, " ")
    : undefined;
}

const PIN_REPLY = /^Pinned /;
const UNPIN_REPLY = /^(Unpinned |No .* account is pinned)/;

/**
 * Judges omp's reply to `/session pin` or `/session unpin`. omp answers failures as ordinary
 * output of a prompt that still ends normally, so the text is the only signal. No reply at all is
 * not a failure.
 */
export function ompAccountPinFailure(reply: string, selector: string | undefined): string | null {
  const text = reply.trim();
  if (text.length === 0) return null;
  return (selector === undefined ? UNPIN_REPLY : PIN_REPLY).test(text)
    ? null
    : `Oh My Pi could not use the chosen account: ${text.slice(0, 300)}`;
}

/**
 * Applies a thread's chosen account to omp sessions. omp keeps the pin in the session process,
 * so a new runtime or session pins again, an unchanged choice sends nothing, and the command's
 * reply is withheld from the transcript.
 */
export function makeOmpAccountPinner() {
  const applied = new WeakMap<object, { sessionId: string; selector: string | undefined }>();
  const replies = new Map<string, Array<string>>();

  const ignoreSessionUpdate: SessionUpdateFilter = (notification) => {
    const reply = replies.get(notification.sessionId);
    const { update } = notification;
    if (reply === undefined || update.sessionUpdate !== "agent_message_chunk") return false;
    if (update.content.type === "text") reply.push(update.content.text);
    return true;
  };

  const afterSessionConfigured: AfterConfigured = Effect.fn("OmpAccountPin.apply")(function* ({
    runtime,
    startResult,
    modelSelection,
  }) {
    const selector = readOmpAccountSelector(modelSelection);
    const { sessionId } = startResult;
    const previous = applied.get(runtime);
    const current = previous?.sessionId === sessionId ? previous.selector : undefined;
    if (selector === current) return;
    const reply: Array<string> = [];
    replies.set(sessionId, reply);
    yield* runtime
      .prompt({
        prompt: [
          {
            type: "text",
            text: selector === undefined ? "/session unpin" : `/session pin ${selector}`,
          },
        ],
      })
      .pipe(Effect.ensuring(Effect.sync(() => replies.delete(sessionId))));
    const failure = ompAccountPinFailure(reply.join(""), selector);
    if (failure !== null) {
      return yield* new EffectAcpErrors.AcpRequestError({ code: -32000, errorMessage: failure });
    }
    applied.set(runtime, { sessionId, selector });
  });

  return { afterSessionConfigured, ignoreSessionUpdate };
}
