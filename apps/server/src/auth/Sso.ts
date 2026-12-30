/**
 * Sso - browser sign-in through OpenID Connect providers, configured in `secrets/sso.json`.
 *
 * @module Sso
 */
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ServerConfig from "../config.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as ManagedLimits from "../policy/managedLimits.ts";
import { makeRemoteRs256Keys, verifyRs256 } from "./rs256Keys.ts";
import { base64UrlEncode } from "./utils.ts";

export const SSO_CONFIG_FILE = "sso.json";
/** Session subjects are this prefix and the provider id. */
export const SSO_SUBJECT_PREFIX = "sso:";
const GOOGLE_ISSUER = "https://accounts.google.com";
const CLOCK_SKEW_SECONDS = 60;
const DISCOVERY_MAX_AGE_MS = 60 * 60 * 1_000;

const NonEmpty = Schema.String.check(Schema.isMinLength(1));
const ProviderId = Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,32}$/));
const providerFields = {
  label: Schema.optionalKey(NonEmpty),
  allowedEmails: Schema.Array(NonEmpty).check(Schema.isMinLength(1)),
};
const SsoConfigFile = Schema.fromJsonString(
  Schema.Struct({
    providers: Schema.Array(
      Schema.Union([
        Schema.Struct({
          type: Schema.Literal("google"),
          id: Schema.optionalKey(ProviderId),
          /** The OAuth client JSON downloaded from Google Cloud, relative to the config file. */
          clientFile: NonEmpty,
          ...providerFields,
        }),
        Schema.Struct({
          type: Schema.Literal("oidc"),
          id: ProviderId,
          issuer: NonEmpty,
          clientId: NonEmpty,
          clientSecret: NonEmpty,
          ...providerFields,
        }),
      ]),
    ),
  }),
);
const decodeConfigFile = Schema.decodeUnknownEffect(SsoConfigFile);
// Google names other client types "installed"; only a web client may redirect to this server.
const decodeGoogleClient = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({ web: Schema.Struct({ client_id: NonEmpty, client_secret: NonEmpty }) }),
  ),
);
const decodeDiscovery = Schema.decodeUnknownEffect(
  Schema.Struct({
    issuer: Schema.String,
    authorization_endpoint: Schema.String,
    token_endpoint: Schema.String,
    jwks_uri: Schema.String,
    token_endpoint_auth_methods_supported: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
);
const decodeTokenResponse = Schema.decodeUnknownEffect(Schema.Struct({ id_token: Schema.String }));
const decodeClaims = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      iss: Schema.String,
      aud: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
      azp: Schema.optionalKey(Schema.String),
      exp: Schema.Number,
      nonce: Schema.String,
      email: Schema.String,
      email_verified: Schema.Literal(true),
    }),
  ),
);

export interface SsoProviderSettings {
  readonly id: string;
  readonly label: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  /** Lowercase emails allowed to receive a session. */
  readonly allowedEmails: ReadonlySet<string>;
}

/** Kept in the browser that started the sign-in, so only that browser can finish it. */
export const SsoTransaction = Schema.Struct({
  provider: ProviderId,
  state: NonEmpty,
  nonce: NonEmpty,
  verifier: NonEmpty,
});
export type SsoTransaction = typeof SsoTransaction.Type;

export class SsoConfigError extends Schema.TaggedError<SsoConfigError>()("SsoConfigError", {
  detail: Schema.String,
}) {
  override get message(): string {
    return this.detail;
  }
}

export class SsoSignInError extends Schema.TaggedError<SsoSignInError>()("SsoSignInError", {
  /** `denied` is a valid sign-in this server does not accept; `failed` is everything else. */
  reason: Schema.Literals(["denied", "failed"]),
  detail: Schema.String,
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message(): string {
    return `SSO sign-in ${this.reason}: ${this.detail}`;
  }
}

export class Sso extends Context.Service<
  Sso,
  {
    readonly providers: ReadonlyArray<{ readonly id: string; readonly label: string }>;
    readonly start: (
      providerId: string,
      redirectUri: string,
    ) => Effect.Effect<
      { readonly authorizationUrl: string; readonly transaction: SsoTransaction },
      SsoSignInError
    >;
    readonly finish: (input: {
      readonly transaction: SsoTransaction;
      readonly state: string;
      readonly code: string;
      readonly redirectUri: string;
    }) => Effect.Effect<{ readonly email: string; readonly label: string }, SsoSignInError>;
  }
>()("t3/auth/Sso") {}

/** HTTPS, or plain HTTP to this machine for a local identity provider. */
function isAllowedEndpoint(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    url.protocol === "https:" ||
    (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  );
}

/** Undefined when the token does not prove a verified identity for this client and sign-in. */
function identityFromClaims(
  json: string,
  expected: { readonly issuer: string; readonly clientId: string; readonly nonce: string },
  nowSeconds: number,
): { readonly email: string } | undefined {
  const claims = decodeClaims(json);
  if (Option.isNone(claims)) return undefined;
  const { aud, azp, email, exp, iss, nonce } = claims.value;
  const audiences = typeof aud === "string" ? [aud] : aud;
  return iss === expected.issuer &&
    audiences.includes(expected.clientId) &&
    (azp === undefined ? audiences.length === 1 : azp === expected.clientId) &&
    exp + CLOCK_SKEW_SECONDS > nowSeconds &&
    nonce === expected.nonce
    ? { email: email.trim().toLowerCase() }
    : undefined;
}

const failed = (detail: string) => (cause: unknown) =>
  new SsoSignInError({ reason: "failed", detail, cause });

const makeProvider = Effect.fn("Sso.makeProvider")(function* (settings: SsoProviderSettings) {
  const httpClient = yield* HttpClient.HttpClient;
  const verifyWithKeys = yield* makeRemoteRs256Keys(httpClient);
  const cached = yield* Ref.make<
    Option.Option<{
      readonly document: Effect.Success<ReturnType<typeof decodeDiscovery>>;
      readonly fetchedAt: number;
    }>
  >(Option.none());

  const discover = Effect.fn("Sso.discover")(function* () {
    const now = yield* Clock.currentTimeMillis;
    const current = yield* Ref.get(cached);
    if (Option.isSome(current) && now - current.value.fetchedAt < DISCOVERY_MAX_AGE_MS) {
      return current.value.document;
    }
    const url = `${settings.issuer.replace(/\/$/u, "")}/.well-known/openid-configuration`;
    const document = yield* httpClient.execute(HttpClientRequest.get(url)).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.json),
      Effect.flatMap(decodeDiscovery),
      Effect.timeout("10 seconds"),
      Effect.mapError(failed(`could not read ${url}`)),
    );
    if (
      document.issuer !== settings.issuer ||
      ![document.authorization_endpoint, document.token_endpoint, document.jwks_uri].every(
        isAllowedEndpoint,
      )
    ) {
      return yield* new SsoSignInError({
        reason: "failed",
        detail: `${url} names another issuer or an endpoint without HTTPS`,
      });
    }
    yield* Ref.set(cached, Option.some({ document, fetchedAt: now }));
    return document;
  });

  const exchange = Effect.fn("Sso.exchange")(function* (
    code: string,
    verifier: string,
    redirectUri: string,
  ) {
    const document = yield* discover();
    const secret = Redacted.value(settings.clientSecret);
    const inBody =
      document.token_endpoint_auth_methods_supported?.includes("client_secret_post") ?? false;
    const request = HttpClientRequest.post(document.token_endpoint).pipe(
      HttpClientRequest.acceptJson,
      HttpClientRequest.bodyUrlParams({
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
        ...(inBody ? { client_id: settings.clientId, client_secret: secret } : {}),
      }),
    );
    const { id_token } = yield* httpClient
      .execute(
        inBody
          ? request
          : HttpClientRequest.basicAuth(
              request,
              encodeURIComponent(settings.clientId),
              encodeURIComponent(secret),
            ),
      )
      .pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap((response) => response.json),
        Effect.flatMap(decodeTokenResponse),
        Effect.timeout("10 seconds"),
        Effect.mapError(failed("the provider did not accept the sign-in code")),
      );
    return { idToken: id_token, jwksUri: document.jwks_uri };
  });

  const identify = Effect.fn("Sso.identify")(function* (
    token: { readonly idToken: string; readonly jwksUri: string },
    nonce: string,
  ) {
    const nowSeconds = Math.floor((yield* Clock.currentTimeMillis) / 1_000);
    const verified = yield* verifyWithKeys(token.jwksUri, (keys) =>
      verifyRs256(token.idToken, keys),
    ).pipe(Effect.mapError(failed("could not read the provider's signing keys")));
    const identity =
      verified === undefined
        ? undefined
        : identityFromClaims(verified.claims, { ...settings, nonce }, nowSeconds);
    if (identity === undefined) {
      return yield* new SsoSignInError({
        reason: "failed",
        detail: "the ID token is not valid, or its email is not verified",
      });
    }
    return identity;
  });

  return { settings, discover, exchange, identify };
});

export const make = Effect.fn("Sso.make")(function* (settings: ReadonlyArray<SsoProviderSettings>) {
  const random = yield* SecureRandom.SecureRandom;
  const digester = yield* Digest.Digest;
  const providers = new Map(
    (yield* Effect.forEach(settings, makeProvider)).map((provider) => [
      provider.settings.id,
      provider,
    ]),
  );

  const providerById = (id: string) => {
    const provider = providers.get(id);
    return provider === undefined
      ? Effect.fail(new SsoSignInError({ reason: "failed", detail: "unknown provider" }))
      : Effect.succeed(provider);
  };
  const randomValue = random
    .randomBytes(32)
    .pipe(Effect.map(base64UrlEncode), Effect.mapError(failed("no secure random values")));

  const start: Sso["Service"]["start"] = Effect.fn("Sso.start")(
    function* (providerId, redirectUri) {
      const { discover, settings } = yield* providerById(providerId);
      const document = yield* discover();
      const [state, nonce, verifier] = yield* Effect.all([randomValue, randomValue, randomValue]);
      const challenge = yield* digester
        .digest(Digest.sha256, new TextEncoder().encode(verifier))
        .pipe(Effect.mapError(failed("could not hash the PKCE verifier")));
      const url = new URL(document.authorization_endpoint);
      for (const [name, value] of Object.entries({
        response_type: "code",
        client_id: settings.clientId,
        redirect_uri: redirectUri,
        scope: "openid email",
        state,
        nonce,
        code_challenge: base64UrlEncode(challenge),
        code_challenge_method: "S256",
        prompt: "select_account",
      })) {
        url.searchParams.set(name, value);
      }
      return {
        authorizationUrl: url.toString(),
        transaction: { provider: providerId, state, nonce, verifier },
      };
    },
  );

  const finish: Sso["Service"]["finish"] = Effect.fn("Sso.finish")(function* ({
    code,
    redirectUri,
    state,
    transaction,
  }) {
    if (state !== transaction.state) {
      return yield* new SsoSignInError({
        reason: "failed",
        detail: "the reply belongs to another sign-in",
      });
    }
    const provider = yield* providerById(transaction.provider);
    const token = yield* provider.exchange(code, transaction.verifier, redirectUri);
    const { email } = yield* provider.identify(token, transaction.nonce);
    if (!provider.settings.allowedEmails.has(email)) {
      return yield* new SsoSignInError({
        reason: "denied",
        detail: `${email} is not in allowedEmails for ${transaction.provider}`,
      });
    }
    return { email, label: provider.settings.label };
  });

  return Sso.of({
    providers: settings.map(({ id, label }) => ({ id, label })),
    start,
    finish,
  });
});

/** Reads `sso.json`; no file means no providers. */
export const readSettings = Effect.fn("Sso.readSettings")(function* (configPath: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const invalid = (file: string) => (cause: { readonly message: string }) =>
    new SsoConfigError({ detail: `${file}: ${cause.message}` });
  const exists = yield* fileSystem.exists(configPath).pipe(Effect.mapError(invalid(configPath)));
  if (!exists) return [];
  const config = yield* fileSystem
    .readFileString(configPath)
    .pipe(Effect.flatMap(decodeConfigFile), Effect.mapError(invalid(configPath)));

  const settings = yield* Effect.forEach(
    config.providers,
    Effect.fnUntraced(function* (provider) {
      const allowedEmails = new Set(
        provider.allowedEmails.map((email) => email.trim().toLowerCase()),
      );
      if (provider.type === "oidc") {
        if (!isAllowedEndpoint(provider.issuer)) {
          return yield* new SsoConfigError({
            detail: `${configPath}: the issuer of ${provider.id} must be an https:// URL`,
          });
        }
        return {
          id: provider.id,
          label: provider.label ?? provider.id,
          issuer: provider.issuer,
          clientId: provider.clientId,
          clientSecret: Redacted.make(provider.clientSecret),
          allowedEmails,
        } satisfies SsoProviderSettings;
      }
      const clientFile = path.resolve(path.dirname(configPath), provider.clientFile);
      const { web } = yield* fileSystem
        .readFileString(clientFile)
        .pipe(Effect.flatMap(decodeGoogleClient), Effect.mapError(invalid(clientFile)));
      return {
        id: provider.id ?? "google",
        label: provider.label ?? "Google",
        issuer: GOOGLE_ISSUER,
        clientId: web.client_id,
        clientSecret: Redacted.make(web.client_secret),
        allowedEmails,
      } satisfies SsoProviderSettings;
    }),
  );
  if (new Set(settings.map(({ id }) => id)).size !== settings.length) {
    return yield* new SsoConfigError({ detail: `${configPath}: two providers share an id` });
  }
  return settings;
});

/** A configuration this server cannot use turns SSO off and leaves pairing codes working. */
export const layer = Layer.effect(
  Sso,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const path = yield* Path.Path;
    const policy = yield* ManagedPolicy.ManagedPolicy;
    const settings = yield* readSettings(path.join(config.secretsDir, SSO_CONFIG_FILE)).pipe(
      Effect.catchTags({
        SsoConfigError: (error) =>
          Effect.logWarning("SSO sign-in disabled", { detail: error.detail }).pipe(Effect.as([])),
      }),
    );
    if (settings.length > 0 && !ManagedLimits.allowsRemoteClients(policy)) {
      yield* Effect.logWarning("SSO sign-in disabled by the managed policy");
      return yield* make([]);
    }
    if (settings.length > 0) {
      yield* Effect.logInfo("SSO sign-in enabled", { providers: settings.map(({ id }) => id) });
    }
    return yield* make(settings);
  }),
);
