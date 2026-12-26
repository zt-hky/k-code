import { MarkedText, markedTextEnglish, translatableMessage } from "../errors/translatable.ts";
import { msg, type Msg } from "gt-i18n";
import type { EnvironmentScopeRequiredError } from "@t3tools/contracts/environmentConnectHttp";
import {
  EnvironmentHttpApi,
  EnvironmentHttpCommonError,
  type EnvironmentAuthInvalidError,
  type EnvironmentConnectApprovalPendingError,
  type EnvironmentInternalError,
  type EnvironmentOperationForbiddenError,
  type EnvironmentRequestInvalidError,
  type EnvironmentResourceNotFoundError,
} from "@t3tools/contracts/environmentHttp";
import * as HttpObservability from "@t3tools/shared/httpObservability";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpApiClient from "effect/http-api/HttpApiClient";

const isEnvironmentHttpCommonError = Schema.is(EnvironmentHttpCommonError);

export class RemoteEnvironmentAuthFetchError extends Schema.TaggedError<RemoteEnvironmentAuthFetchError>()(
  "RemoteEnvironmentAuthFetchError",
  {
    message: Schema.String,
    i18nMessage: Schema.optionalKey(MarkedText),
    cause: Schema.Defect(),
  },
) {}

class RemoteEnvironmentAuthInvalidJsonError extends Schema.TaggedError<RemoteEnvironmentAuthInvalidJsonError>()(
  "RemoteEnvironmentAuthInvalidJsonError",
  {
    message: Schema.String,
    i18nMessage: Schema.optionalKey(MarkedText),
    cause: Schema.Defect(),
  },
) {}

export class RemoteEnvironmentAuthUndeclaredStatusError extends Schema.TaggedError<RemoteEnvironmentAuthUndeclaredStatusError>()(
  "RemoteEnvironmentAuthUndeclaredStatusError",
  {
    status: Schema.Number,
    requestUrl: Schema.String,
  },
) {
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [
      msg`Remote environment endpoint ${{ url: this.requestUrl }} returned undeclared status ${{ status: String(this.status) }}.`,
    ];
  }
}

export class RemoteEnvironmentAuthTimeoutError extends Schema.TaggedError<RemoteEnvironmentAuthTimeoutError>()(
  "RemoteEnvironmentAuthTimeoutError",
  {
    requestUrl: Schema.String,
    timeoutMs: Schema.Number,
  },
) {
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [
      msg`Remote environment endpoint ${{ url: this.requestUrl }} timed out after ${{ timeoutMs: String(this.timeoutMs) }}ms.`,
    ];
  }
}

/** The remote's edge (Cloudflare Access) wants a sign-in the user declined to finish. */
class RemoteEnvironmentAccessSignInRequiredError extends Schema.TaggedError<RemoteEnvironmentAccessSignInRequiredError>()(
  "RemoteEnvironmentAccessSignInRequiredError",
  {
    origin: Schema.String,
  },
) {
  override get message(): string {
    return `Sign in to Cloudflare Access to reach ${this.origin}.`;
  }
}

export type RemoteAccessRecovery = "authorized" | "not-gated" | "cancelled";

/**
 * A platform hook for an identity wall in front of a remote origin. Browser fetches see only
 * a network failure there, so the platform probes the origin and signs in out of band.
 */
export interface RemoteAccessGate {
  readonly recover: (origin: string) => Promise<RemoteAccessRecovery>;
}

// A person signing in to Access takes longer than any request timeout, so deadlines wait the
// sign-in out and then grant the retried request a fresh full allowance.
let accessSignIns = 0;

const withDeadline = <A, E, R>(request: Effect.Effect<A, E, R>, timeoutMs: number) => {
  const deadline = Effect.gen(function* () {
    yield* Effect.sleep(Duration.millis(timeoutMs));
    while (accessSignIns > 0) {
      while (accessSignIns > 0) yield* Effect.sleep(Duration.millis(250));
      yield* Effect.sleep(Duration.millis(timeoutMs));
    }
    return Option.none<A>();
  });
  return Effect.raceFirst(request.pipe(Effect.asSome), deadline);
};

const gateFetch =
  (fetchFn: typeof globalThis.fetch, gate: RemoteAccessGate): typeof globalThis.fetch =>
  async (input, init) => {
    try {
      return await fetchFn(input, init);
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      const url = input instanceof Request ? input.url : String(input);
      const origin = URL.canParse(url) ? new URL(url).origin : null;
      if (origin === null) throw error;
      accessSignIns += 1;
      const outcome = await gate
        .recover(origin)
        .catch(() => "not-gated" as const)
        .finally(() => {
          accessSignIns -= 1;
        });
      if (outcome === "cancelled") throw new RemoteEnvironmentAccessSignInRequiredError({ origin });
      // A streamed body is spent; the caller's own retry resends it with the new credential.
      if (outcome === "not-gated" || init?.body instanceof ReadableStream) throw error;
      return fetchFn(input, init);
    }
  };
const isRemoteEnvironmentAuthTimeoutError = Schema.is(RemoteEnvironmentAuthTimeoutError);
const isUnansweredRequest = Schema.is(
  Schema.Union([RemoteEnvironmentAuthTimeoutError, RemoteEnvironmentAuthFetchError]),
);
const isUnexpectedAnswer = Schema.is(
  Schema.Union([RemoteEnvironmentAuthUndeclaredStatusError, RemoteEnvironmentAuthInvalidJsonError]),
);

/**
 * A request to `environment` that failed on the way, without the address and status its error is
 * worded with. Null for an error the environment itself explained.
 */
export const environmentRequestFailure = (
  error: unknown,
  environment: string,
): string | Msg | null =>
  isUnansweredRequest(error)
    ? msg`${{ environment }} didn't answer.`
    : isUnexpectedAnswer(error)
      ? msg`${{ environment }} gave an unexpected answer.`
      : null;

export type RemoteEnvironmentRequestError =
  | EnvironmentRequestInvalidError
  | EnvironmentAuthInvalidError
  | EnvironmentScopeRequiredError
  | EnvironmentOperationForbiddenError
  | EnvironmentResourceNotFoundError
  | EnvironmentInternalError
  | EnvironmentConnectApprovalPendingError
  | RemoteEnvironmentAuthFetchError
  | RemoteEnvironmentAuthInvalidJsonError
  | RemoteEnvironmentAuthUndeclaredStatusError
  | RemoteEnvironmentAuthTimeoutError
  | RemoteEnvironmentAccessSignInRequiredError;

export const layerRemoteHttpClient = (
  fetchFn: typeof globalThis.fetch,
  gate?: RemoteAccessGate,
): Layer.Layer<HttpClient.HttpClient> =>
  Layer.merge(
    FetchHttpClient.layer.pipe(
      Layer.provide(
        Layer.succeed(
          FetchHttpClient.Fetch,
          gate === undefined ? fetchFn : gateFetch(fetchFn, gate),
        ),
      ),
    ),
    HttpObservability.layer,
  );

const remoteApiBaseUrl = (httpBaseUrl: string): string => {
  const url = new URL(httpBaseUrl);
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  return url.toString();
};

export const makeEnvironmentHttpApiClient = (httpBaseUrl: string) =>
  HttpApiClient.make(EnvironmentHttpApi, {
    baseUrl: remoteApiBaseUrl(httpBaseUrl),
  });

type EnvironmentHttpApiGroup = keyof typeof EnvironmentHttpApi.groups;

const buildGroupClient = <Group extends EnvironmentHttpApiGroup>(
  httpClient: HttpClient.HttpClient,
  group: Group,
  baseUrl: string,
) => HttpApiClient.group(EnvironmentHttpApi, { httpClient, group, baseUrl });

// Building either compiles a codec per endpoint, which on a phone costs more than the request.
// Both are reused per origin: the API registers no client middleware, so the context a group
// client captures when built is never read.
const groupClients = new WeakMap<HttpClient.HttpClient, Map<string, unknown>>();
const urlBuilders = new Map<string, HttpApiClient.UrlBuilder<typeof EnvironmentHttpApi>>();

export const makeEnvironmentHttpApiGroupClient = <Group extends EnvironmentHttpApiGroup>(
  httpBaseUrl: string,
  group: Group,
) =>
  Effect.flatMap(HttpClient.HttpClient, (httpClient) => {
    const baseUrl = remoteApiBaseUrl(httpBaseUrl);
    const key = `${group} ${baseUrl}`;
    let clients = groupClients.get(httpClient);
    if (clients === undefined) {
      clients = new Map();
      groupClients.set(httpClient, clients);
    }
    const cached = clients.get(key) as
      | Effect.Success<ReturnType<typeof buildGroupClient<Group>>>
      | undefined;
    if (cached !== undefined) return Effect.succeed(cached);
    return buildGroupClient(httpClient, group, baseUrl).pipe(
      Effect.map((client) => {
        clients.set(key, client);
        return client;
      }),
    );
  });

const isAccessSignInRequired = Schema.is(RemoteEnvironmentAccessSignInRequiredError);

const findAccessSignInRequired = (
  cause: unknown,
): RemoteEnvironmentAccessSignInRequiredError | undefined => {
  for (let current = cause, depth = 0; depth < 4; depth += 1) {
    if (isAccessSignInRequired(current)) return current;
    if (typeof current !== "object" || current === null || !("cause" in current)) return undefined;
    current = current.cause;
  }
  return undefined;
};

export const makeEnvironmentHttpApiUrlBuilder = (httpBaseUrl: string) => {
  const baseUrl = remoteApiBaseUrl(httpBaseUrl);
  let builder = urlBuilders.get(baseUrl);
  if (builder === undefined) {
    builder = HttpApiClient.urlBuilder(EnvironmentHttpApi, { baseUrl });
    urlBuilders.set(baseUrl, builder);
  }
  return builder;
};

const failRemoteRequest = (
  requestUrl: string,
  cause: unknown,
): Effect.Effect<never, RemoteEnvironmentRequestError> => {
  if (isRemoteEnvironmentAuthTimeoutError(cause)) {
    return Effect.fail(cause);
  }
  const signInRequired = findAccessSignInRequired(cause);
  if (signInRequired !== undefined) {
    return Effect.fail(signInRequired);
  }
  if (isEnvironmentHttpCommonError(cause)) {
    return Effect.fail(cause);
  }
  if (Schema.isSchemaError(cause)) {
    return Effect.fail(
      new RemoteEnvironmentAuthInvalidJsonError({
        ...translatableMessage(
          msg`Remote environment endpoint returned an invalid response from ${{ url: requestUrl }}.`,
        ),
        cause,
      }),
    );
  }
  if (HttpClientError.isHttpClientError(cause) && cause.response !== undefined) {
    const response = cause.response;
    if (response.status < 200 || response.status >= 300) {
      return Effect.fail(
        new RemoteEnvironmentAuthUndeclaredStatusError({ requestUrl, status: response.status }),
      );
    }
    return Effect.fail(
      new RemoteEnvironmentAuthInvalidJsonError({
        ...translatableMessage(
          msg`Remote environment endpoint returned an invalid response from ${{ url: requestUrl }}.`,
        ),
        cause,
      }),
    );
  }
  return Effect.fail(
    new RemoteEnvironmentAuthFetchError({
      ...translatableMessage(
        msg`Failed to fetch remote environment endpoint ${{ url: requestUrl }} (${{ cause: String(cause) }}).`,
      ),
      cause,
    }),
  );
};

const REMOTE_REQUEST_HEDGE_DELAY = Duration.seconds(2);

/**
 * Starts one identical attempt if an idempotent request has not settled after
 * `REMOTE_REQUEST_HEDGE_DELAY`: Tailscale can black-hole the first connection after a wake.
 * Once both run, the first success wins; it fails only when both attempts fail.
 */
export const hedgeIdempotentRequest = <A, E, R>(
  request: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.scopedWith((scope) =>
    Effect.forkIn(request, scope, { startImmediately: true }).pipe(
      Effect.flatMap((first) =>
        Fiber.join(first).pipe(
          Effect.timeoutOrElse({
            duration: REMOTE_REQUEST_HEDGE_DELAY,
            orElse: () => Effect.race(Fiber.join(first), request),
          }),
        ),
      ),
    ),
  );

export const executeEnvironmentHttpRequest = <A, E, R>(
  requestUrl: string,
  timeoutMs: number,
  request: Effect.Effect<A, E, R>,
): Effect.Effect<A, RemoteEnvironmentRequestError, R> =>
  request.pipe(
    (effect) => withDeadline(effect, timeoutMs),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(new RemoteEnvironmentAuthTimeoutError({ requestUrl, timeoutMs })),
        onSome: Effect.succeed,
      }),
    ),
    Effect.catch((cause) => failRemoteRequest(requestUrl, cause)),
  );
