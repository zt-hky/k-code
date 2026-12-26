import type { ProviderOptionSelection } from "@t3tools/contracts/model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { OMP_ACCOUNT_AUTOMATIC, OMP_ACCOUNT_OPTION_ID } from "@t3tools/contracts/ompControl";
import type { OrchestrationV2ProviderThread } from "@t3tools/contracts/orchestrationV2";
import type { UsageLimitsReport } from "@t3tools/contracts/providerUsageLimits";

type UsageLimitsAccount = UsageLimitsReport["accounts"][number];
type OptionList = ReadonlyArray<ProviderOptionSelection> | undefined;

export function isSessionPinCommand(prompt: string): boolean {
  return /^\/session\s+pin$/i.test(prompt.trim());
}

/** Model slugs read `<upstream>/<model>`; omp accounts belong to that upstream. */
export function modelUpstreamProvider(model: string | null | undefined): string | null {
  const separator = model?.indexOf("/") ?? -1;
  return model && separator > 0 ? model.slice(0, separator) : null;
}

export function isPinnableAccount(account: UsageLimitsAccount, upstream: string | null): boolean {
  return (
    upstream !== null &&
    account.nativeProvider === upstream &&
    (account.email !== undefined || account.nativeAccountId !== undefined)
  );
}

/** The value `/session pin` accepts for an account. */
export function accountSelector(
  account: Pick<UsageLimitsAccount, "email" | "nativeAccountId">,
): string | undefined {
  return account.email ?? account.nativeAccountId;
}

/** The account option as stored, `OMP_ACCOUNT_AUTOMATIC` included. */
export function readAccountOption(options: OptionList): string | undefined {
  const value = options?.find((option) => option.id === OMP_ACCOUNT_OPTION_ID)?.value;
  return typeof value === "string" ? value : undefined;
}

/** The email or account id a selection pins; none for Automatic. */
export function readAccountSelector(options: OptionList): string | undefined {
  const value = readAccountOption(options);
  return value === OMP_ACCOUNT_AUTOMATIC ? undefined : value;
}

/** Options with the account set (or cleared with `undefined`); `undefined` when none remain. */
export function withAccountOption(
  options: OptionList,
  selector: string | undefined,
): ProviderOptionSelection[] | undefined {
  const rest = options?.filter((option) => option.id !== OMP_ACCOUNT_OPTION_ID) ?? [];
  const next =
    selector === undefined ? rest : [...rest, { id: OMP_ACCOUNT_OPTION_ID, value: selector }];
  return next.length === 0 ? undefined : next;
}

/** The account is per thread: it must never become a remembered or default option. */
export function withoutAccountOption(options: OptionList): ProviderOptionSelection[] | undefined {
  return withAccountOption(options, undefined);
}

/** A selection without its account, for state that outlives the thread. */
export function withoutAccountSelection<T extends ModelSelection>(selection: T): T {
  if (readAccountOption(selection.options) === undefined) return selection;
  const { options: _options, ...rest } = selection;
  const options = withoutAccountOption(selection.options);
  return (options === undefined ? rest : { ...rest, options }) as T;
}

/**
 * `next` with the account `previous` pinned, when `next` names none and is for the same instance
 * and upstream. Another upstream has other accounts, so the pin does not follow the model there.
 */
export function carryAccountOption<T extends ModelSelection>(
  previous: ModelSelection | null | undefined,
  next: T,
): T {
  const selector = readAccountOption(previous?.options);
  if (
    selector === undefined ||
    readAccountOption(next.options) !== undefined ||
    previous?.instanceId !== next.instanceId ||
    modelUpstreamProvider(previous.model) !== modelUpstreamProvider(next.model)
  ) {
    return next;
  }
  return { ...next, options: withAccountOption(next.options, selector) };
}

/** What decides the serving account: the thread's choice, else omp's record of its last turn. */
export interface ThreadAccountChoice {
  readonly upstream: string | null;
  readonly selector: string | undefined;
  readonly credentialPin: string | undefined;
}

type MatchableAccount = Pick<
  UsageLimitsAccount,
  "nativeProvider" | "email" | "nativeAccountId" | "credentialPin"
>;

/** The account `selector` names within `upstream`. */
export function findChosenAccount<T extends MatchableAccount>(
  accounts: readonly T[],
  upstream: string | null,
  selector: string | undefined,
): T | undefined {
  if (upstream === null || selector === undefined) return undefined;
  const wanted = selector.toLowerCase();
  return accounts.find(
    (account) =>
      account.nativeProvider === upstream &&
      [account.email, account.nativeAccountId].some((value) => value?.toLowerCase() === wanted),
  );
}

/**
 * The account serving the thread: the chosen one, else the one omp last recorded, else the only
 * account of the upstream. With several and no record omp decides per request, so none is named.
 */
export function resolveServingAccount<T extends MatchableAccount>(
  accounts: readonly T[],
  choice: ThreadAccountChoice,
): { readonly account: T; readonly chosen: boolean } | undefined {
  const { upstream, selector, credentialPin } = choice;
  if (upstream === null) return undefined;
  const chosen = findChosenAccount(accounts, upstream, selector);
  if (chosen !== undefined) return { account: chosen, chosen: true };
  const ofUpstream = accounts.filter((account) => account.nativeProvider === upstream);
  const recorded =
    credentialPin === undefined
      ? undefined
      : ofUpstream.find((account) => account.credentialPin === credentialPin);
  if (recorded !== undefined) return { account: recorded, chosen: false };
  return ofUpstream.length === 1 ? { account: ofUpstream[0]!, chosen: false } : undefined;
}

/** The account omp last recorded as serving the thread for `upstream`. */
export function threadAccountPin(
  providerThread:
    | { readonly nativeMetadata?: OrchestrationV2ProviderThread["nativeMetadata"] }
    | undefined,
  upstream: string | null,
) {
  return upstream === null ? undefined : providerThread?.nativeMetadata?.accountPins?.[upstream];
}

/** The upstream and account choice for a thread running `selection`. */
export function threadAccountChoice(input: {
  readonly selection: Pick<ModelSelection, "model" | "options"> | null | undefined;
  readonly providerThread: Parameters<typeof threadAccountPin>[0];
}): ThreadAccountChoice {
  const upstream = modelUpstreamProvider(input.selection?.model);
  return {
    upstream,
    selector: readAccountSelector(input.selection?.options),
    credentialPin: threadAccountPin(input.providerThread, upstream)?.hash,
  };
}
