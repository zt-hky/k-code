// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect's Crypto cannot verify RS256 with a JWK.
import * as NodeCrypto from "node:crypto";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import type * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

const KEYS_MAX_AGE_MS = 60 * 60 * 1_000;
const KEYS_MIN_REFRESH_MS = 60 * 1_000;

const JsonWebKey = Schema.Struct({
  kid: Schema.String,
  kty: Schema.Literal("RSA"),
  n: Schema.String,
  e: Schema.String,
});
const decodeKeySet = Schema.decodeUnknownEffect(
  Schema.Struct({ keys: Schema.Array(Schema.Unknown) }),
);
const decodeKey = Schema.decodeUnknownOption(JsonWebKey);
const decodeHeader = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ alg: Schema.Literal("RS256"), kid: Schema.String })),
);

export type Rs256Keys = ReadonlyMap<string, NodeCrypto.KeyObject>;

/** Checks the signature only and returns the claims as JSON text; callers judge the claims. */
export function verifyRs256(
  token: string,
  keys: Rs256Keys,
): { readonly claims: string } | { readonly missingKeyId: string } | undefined {
  const [encodedHeader, encodedClaims, encodedSignature, ...rest] = token.split(".");
  if (!encodedHeader || !encodedClaims || !encodedSignature || rest.length > 0) return undefined;
  const header = decodeHeader(Buffer.from(encodedHeader, "base64url").toString("utf8"));
  if (Option.isNone(header)) return undefined;
  const key = keys.get(header.value.kid);
  if (key === undefined) return { missingKeyId: header.value.kid };
  const signed = NodeCrypto.verify(
    "RSA-SHA256",
    Buffer.from(`${encodedHeader}.${encodedClaims}`),
    key,
    Buffer.from(encodedSignature, "base64url"),
  );
  return signed ? { claims: Buffer.from(encodedClaims, "base64url").toString("utf8") } : undefined;
}

/** Caches an issuer's published keys and refetches them when they age or a token names a new one. */
export const makeRemoteRs256Keys = Effect.fn("rs256Keys.makeRemote")(function* (
  httpClient: HttpClient.HttpClient,
) {
  const cache = yield* Ref.make<{ readonly keys: Rs256Keys; readonly fetchedAt: number }>({
    keys: new Map(),
    fetchedAt: Number.NEGATIVE_INFINITY,
  });

  const refresh = Effect.fn("rs256Keys.refresh")(function* (url: string) {
    const response = yield* httpClient
      .execute(HttpClientRequest.get(url))
      .pipe(Effect.flatMap(HttpClientResponse.filterStatusOk), Effect.timeout("10 seconds"));
    const keySet = yield* response.json.pipe(Effect.flatMap(decodeKeySet));
    const keys = new Map<string, NodeCrypto.KeyObject>();
    for (const candidate of keySet.keys) {
      const key = decodeKey(candidate);
      if (Option.isSome(key)) {
        keys.set(
          key.value.kid,
          NodeCrypto.createPublicKey({
            key: { kty: "RSA", n: key.value.n, e: key.value.e },
            format: "jwk",
          }),
        );
      }
    }
    yield* Ref.set(cache, { keys, fetchedAt: yield* Clock.currentTimeMillis });
    return keys;
  });

  /** Runs `verify` with the current keys, and once more if it names a key published since. */
  return Effect.fn("rs256Keys.verify")(function* <A extends object>(
    url: string,
    verify: (keys: Rs256Keys) => A | { readonly missingKeyId: string } | undefined,
  ) {
    const current = yield* Ref.get(cache);
    const now = yield* Clock.currentTimeMillis;
    const keys = now - current.fetchedAt > KEYS_MAX_AGE_MS ? yield* refresh(url) : current.keys;
    const result = verify(keys);
    if (result === undefined || !("missingKeyId" in result)) return result;
    const { fetchedAt } = yield* Ref.get(cache);
    if (now - fetchedAt <= KEYS_MIN_REFRESH_MS) return undefined;
    const retried = verify(yield* refresh(url));
    return retried === undefined || "missingKeyId" in retried ? undefined : retried;
  });
});
