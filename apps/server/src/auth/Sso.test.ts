// oxlint-disable-next-line effecttsgo/node-builtin-import -- Tests sign ID tokens like an identity provider does.
import * as NodeCrypto from "node:crypto";
import * as EffectNodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { EnvironmentHttpApi } from "@t3tools/contracts/environmentHttp";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Etag from "effect/http/Etag";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as EnvironmentAuth from "./EnvironmentAuth.ts";
import * as ServerSecretStore from "./ServerSecretStore.ts";
import * as AuthHttp from "./http.ts";
import * as Sso from "./Sso.ts";
import * as SsoHttp from "./ssoHttp.ts";

const { publicKey, privateKey } = NodeCrypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherKey = NodeCrypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
const ISSUER = "https://id.example.com";
const provider = (id: string, label: string): Sso.SsoProviderSettings => ({
  id,
  label,
  issuer: ISSUER,
  clientId: "client-1",
  clientSecret: Redacted.make("secret-1"),
  allowedEmails: new Set(["owner@example.com"]),
});

function signIdToken(claims: Record<string, unknown>, key = privateKey): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${encode({ alg: "RS256", kid: "kid-1" })}.${encode({
    iss: ISSUER,
    aud: "client-1",
    // Valid under both the test and the wall clock.
    exp: 4_000_000_000,
    email: "Owner@Example.com",
    email_verified: true,
    ...claims,
  })}`;
  return `${input}.${NodeCrypto.sign("RSA-SHA256", Buffer.from(input), key).toString("base64url")}`;
}

class AuthTestApi extends HttpApi.make("environment").add(EnvironmentHttpApi.groups.auth) {}

/** A server with two providers whose identity provider answers with `idToken`. */
const makeServer = () => {
  const idp = { idToken: "", tokenRequests: [] as Array<URLSearchParams> };
  const layerIdp = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => {
        const path = new URL(request.url).pathname;
        if (path === "/token" && request.body._tag === "Uint8Array") {
          idp.tokenRequests.push(new URLSearchParams(new TextDecoder().decode(request.body.body)));
        }
        return HttpClientResponse.fromWeb(
          request,
          Response.json(
            path === "/token"
              ? { id_token: idp.idToken }
              : path === "/keys"
                ? { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "kid-1" }] }
                : {
                    issuer: ISSUER,
                    authorization_endpoint: `${ISSUER}/authorize`,
                    token_endpoint: `${ISSUER}/token`,
                    jwks_uri: `${ISSUER}/keys`,
                    token_endpoint_auth_methods_supported: ["client_secret_post"],
                  },
          ),
        );
      }),
    ),
  );
  const layerConfig = ServerConfig.layerTest(process.cwd(), { prefix: "t3-sso-test-" });
  const layerPlatform = Layer.mergeAll(NodeServices.layer, EffectNodeCrypto.layer);
  const layerSso = Layer.effect(
    Sso.Sso,
    Sso.make([provider("google", "Google"), provider("work", "Work")]),
  ).pipe(Layer.provide(layerIdp));
  const routes = Layer.mergeAll(HttpApiBuilder.layer(AuthTestApi), SsoHttp.layer).pipe(
    Layer.provide(AuthHttp.layer),
    Layer.provide(layerSso),
    Layer.provide(AuthHttp.layerAuthenticatedAuth),
    Layer.provideMerge(
      EnvironmentAuth.layer.pipe(
        Layer.provide(SqlitePersistence.layerMemory),
        Layer.provideMerge(ServerSecretStore.layer),
        Layer.provide(ServerEnvironment.layerIdentity),
        Layer.provide(ManagedPolicy.layerTest()),
        Layer.provide(layerConfig),
      ),
    ),
    Layer.provide(layerConfig),
    Layer.provideMerge(
      HttpPlatform.layer.pipe(
        Layer.provideMerge(layerPlatform),
        Layer.provideMerge(Etag.layerWeak),
      ),
    ),
  );
  const { handler, dispose } = HttpRouter.toWebHandler(routes, { disableLogger: true });
  const get = (path: string, cookie = "") =>
    handler(
      new Request(`http://code.example.com${path}`, {
        headers: { cookie, host: "code.example.com", "x-forwarded-proto": "https" },
      }),
    );
  const start = async (id = "google") => {
    const response = await get(`/api/auth/sso/${id}`);
    const url = new URL(response.headers.get("location") ?? "");
    return {
      url,
      setCookie: response.headers.getSetCookie()[0] ?? "",
      cookie: response.headers.getSetCookie()[0]?.split(";", 1)[0] ?? "",
      state: url.searchParams.get("state") ?? "",
      nonce: url.searchParams.get("nonce") ?? "",
    };
  };
  return { idp, get, start, dispose };
};

const withServer = (use: (server: ReturnType<typeof makeServer>) => Promise<void>) =>
  Effect.acquireUseRelease(
    Effect.sync(makeServer),
    (server) => Effect.promise(() => use(server)),
    (server) => Effect.promise(() => server.dispose()),
  );

const sessionCookie = (response: Response) =>
  response.headers.getSetCookie().find((cookie) => cookie.startsWith("t3_session"));

describe("SSO sign-in", () => {
  it.effect("offers every provider and turns a verified identity into a browser session", () =>
    withServer(async ({ get, idp, start }) => {
      expect(await (await get("/api/auth/session")).json()).toMatchObject({
        authenticated: false,
        auth: {
          bootstrapMethods: ["one-time-token"],
          ssoProviders: [
            { id: "google", label: "Google" },
            { id: "work", label: "Work" },
          ],
        },
      });

      const { cookie, nonce, setCookie, state, url } = await start();
      const redirectUri = "https://code.example.com/api/auth/sso/google/callback";
      expect(url.origin + url.pathname).toBe(`${ISSUER}/authorize`);
      expect(url.searchParams.get("redirect_uri")).toBe(redirectUri);
      expect(setCookie).toMatch(/^__Host-t3_sso=.*HttpOnly.*Secure.*SameSite=Lax/);

      idp.idToken = signIdToken({ nonce });
      const callback = await get(`/api/auth/sso/google/callback?code=c1&state=${state}`, cookie);
      expect(callback.status).toBe(302);
      expect(callback.headers.get("location")).toBe("/");
      const [exchange] = idp.tokenRequests;
      expect(exchange?.get("redirect_uri")).toBe(redirectUri);
      expect(
        NodeCrypto.createHash("sha256")
          .update(exchange?.get("code_verifier") ?? "")
          .digest("base64url"),
      ).toBe(url.searchParams.get("code_challenge"));

      const session = sessionCookie(callback) ?? "";
      expect(session).toMatch(/HttpOnly.*Secure/);
      expect(await (await get("/api/auth/session", session.split(";", 1)[0])).json()).toMatchObject(
        { authenticated: true, sessionMethod: "browser-session-cookie" },
      );
    }),
  );

  it.effect.each([
    ["an email outside the allowlist", { email: "intruder@example.com" }, "denied"],
    ["an unverified email", { email_verified: false }, "failed"],
    ["another sign-in's nonce", { nonce: "other" }, "failed"],
    ["another client's token", { aud: "client-2" }, "failed"],
    ["another issuer", { iss: "https://evil.example.com" }, "failed"],
    ["an expired token", { exp: 1 }, "failed"],
  ] as const)("refuses %s", ([, claims, reason]) =>
    withServer(async ({ get, idp, start }) => {
      const { cookie, nonce, state } = await start();
      idp.idToken = signIdToken({ nonce, ...claims });
      const response = await get(`/api/auth/sso/google/callback?code=c1&state=${state}`, cookie);
      expect(response.headers.get("location")).toBe(`/pair?sso_error=${reason}`);
      expect(sessionCookie(response)).toBeUndefined();
    }),
  );

  it.effect("refuses a forged signature and a reply this browser did not ask for", () =>
    withServer(async ({ get, idp, start }) => {
      const { cookie, nonce, state } = await start();
      idp.idToken = signIdToken({ nonce }, otherKey);
      const forged = await get(`/api/auth/sso/google/callback?code=c1&state=${state}`, cookie);
      expect(forged.headers.get("location")).toBe("/pair?sso_error=failed");

      idp.idToken = signIdToken({ nonce });
      idp.tokenRequests.length = 0;
      for (const [path, sent] of [
        [`/api/auth/sso/google/callback?code=c1&state=other`, cookie],
        [`/api/auth/sso/google/callback?code=c1&state=${state}`, ""],
        [`/api/auth/sso/work/callback?code=c1&state=${state}`, cookie],
        [`/api/auth/sso/google/callback?error=access_denied&state=${state}`, cookie],
        [`/api/auth/sso/unknown`, ""],
      ] as const) {
        const response = await get(path, sent);
        expect(response.headers.get("location")).toBe("/pair?sso_error=failed");
        expect(sessionCookie(response)).toBeUndefined();
      }
      expect(idp.tokenRequests).toEqual([]);
    }),
  );
});

it.layer(NodeServices.layer)("Sso.readSettings", (it) => {
  const readConfig = Effect.fnUntraced(function* (files: Record<string, unknown>) {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-sso-config-" });
    for (const [name, content] of Object.entries(files)) {
      yield* fileSystem.writeFileString(path.join(dir, name), JSON.stringify(content));
    }
    return yield* Sso.readSettings(path.join(dir, Sso.SSO_CONFIG_FILE));
  });
  const google = { type: "google", clientFile: "google.json", allowedEmails: ["Me@Example.com "] };
  const oidc = {
    type: "oidc",
    id: "work",
    label: "Work",
    issuer: ISSUER,
    clientId: "client-1",
    clientSecret: "secret-1",
    allowedEmails: ["me@example.com"],
  };
  const webClient = { web: { client_id: "g-id", client_secret: "g-secret", project_id: "p" } };

  it.effect("reads Google's downloaded client file beside other providers", () =>
    Effect.gen(function* () {
      expect(yield* readConfig({})).toEqual([]);
      const settings = yield* readConfig({
        "sso.json": { providers: [google, oidc] },
        "google.json": webClient,
      });
      expect(settings).toMatchObject([
        {
          id: "google",
          label: "Google",
          issuer: "https://accounts.google.com",
          clientId: "g-id",
          allowedEmails: new Set(["me@example.com"]),
        },
        { id: "work", label: "Work", issuer: ISSUER },
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    ["a missing client file", { providers: [google] }, {}],
    ["a desktop client", { providers: [google] }, { "google.json": { installed: webClient.web } }],
    ["no allowed emails", { providers: [{ ...oidc, allowedEmails: [] }] }, {}],
    ["an issuer without HTTPS", { providers: [{ ...oidc, issuer: "http://id.example.com" }] }, {}],
    ["a repeated id", { providers: [oidc, oidc] }, {}],
  ] as const)("rejects %s", ([, config, files]) =>
    Effect.gen(function* () {
      const error = yield* readConfig({ "sso.json": config, ...files }).pipe(Effect.flip);
      expect(error._tag).toBe("SsoConfigError");
    }).pipe(Effect.scoped),
  );
});
