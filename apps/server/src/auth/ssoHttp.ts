import { SSO_ROUTE_PREFIX } from "@t3tools/contracts/auth";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { requestUrl } from "../requestUrl.ts";
import * as EnvironmentAuth from "./EnvironmentAuth.ts";
import * as SessionStore from "./SessionStore.ts";
import { sessionCookieOptions } from "./http.ts";
import * as Sso from "./Sso.ts";
import { deriveAuthClientMetadata } from "./utils.ts";

const NO_STORE = {
  "cache-control": "no-store",
  pragma: "no-cache",
  // The callback URL carries the sign-in code.
  "referrer-policy": "no-referrer",
};

const TransactionCookie = Schema.fromJsonString(Sso.SsoTransaction);
const encodeTransaction = Schema.encodeEffect(TransactionCookie);
const decodeTransaction = Schema.decodeUnknownOption(TransactionCookie);

// `__Host-` keeps sibling subdomains from planting a transaction of their own.
const transactionCookieName = (secure: boolean) => (secure ? "__Host-t3_sso" : "t3_sso");

const requestContext = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const providerId = (yield* HttpRouter.params).provider ?? "";
  const url = Option.getOrElse(requestUrl(request), () => new URL("http://localhost"));
  const cookieOptions = sessionCookieOptions(request);
  return {
    request,
    providerId,
    searchParams: url.searchParams,
    cookieOptions,
    transactionCookie: transactionCookieName(cookieOptions.secure),
    redirectUri: `${url.origin}${SSO_ROUTE_PREFIX}/${providerId}/callback`,
  };
});

const backToPairing = (reason: Sso.SsoSignInError["reason"]) =>
  HttpServerResponse.redirect(`/pair?sso_error=${reason}`, { status: 302, headers: NO_STORE });

const signInFailed = (error: Sso.SsoSignInError) =>
  Effect.logWarning("SSO sign-in did not complete", {
    reason: error.reason,
    detail: error.detail,
    cause: error.cause,
  }).pipe(Effect.as(backToPairing(error.reason)));

const startRoute = (sso: Sso.Sso["Service"]) =>
  HttpRouter.add(
    "GET",
    `${SSO_ROUTE_PREFIX}/:provider`,
    Effect.gen(function* () {
      const { cookieOptions, providerId, redirectUri, transactionCookie } = yield* requestContext;
      const { authorizationUrl, transaction } = yield* sso.start(providerId, redirectUri);
      return yield* HttpServerResponse.redirect(authorizationUrl, {
        status: 302,
        headers: NO_STORE,
      }).pipe(
        HttpServerResponse.setCookie(
          transactionCookie,
          yield* encodeTransaction(transaction).pipe(Effect.orDie),
          { ...cookieOptions, maxAge: Duration.minutes(10) },
        ),
        Effect.orDie,
      );
    }).pipe(Effect.catchTags({ SsoSignInError: signInFailed })),
  );

const callbackRoute = (sso: Sso.Sso["Service"]) =>
  HttpRouter.add(
    "GET",
    `${SSO_ROUTE_PREFIX}/:provider/callback`,
    Effect.gen(function* () {
      const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
      const sessions = yield* SessionStore.SessionStore;
      const { cookieOptions, providerId, redirectUri, request, searchParams, transactionCookie } =
        yield* requestContext;

      const signIn = Effect.gen(function* () {
        const transaction = decodeTransaction(request.cookies[transactionCookie]);
        const code = searchParams.get("code");
        if (Option.isNone(transaction) || transaction.value.provider !== providerId || !code) {
          return yield* new Sso.SsoSignInError({
            reason: "failed",
            detail: `the provider's reply has no code or no matching sign-in (error: ${searchParams.get("error") ?? "none"})`,
          });
        }
        const identity = yield* sso.finish({
          transaction: transaction.value,
          state: searchParams.get("state") ?? "",
          code,
          redirectUri,
        });
        const issued = yield* serverAuth
          .createTrustedBrowserSession({
            subject: `${Sso.SSO_SUBJECT_PREFIX}${providerId}`,
            requestMetadata: {
              ...deriveAuthClientMetadata({ request }),
              label: `${identity.label} (${identity.email})`,
            },
          })
          .pipe(
            Effect.mapError(
              (cause) =>
                new Sso.SsoSignInError({
                  reason: "failed",
                  detail: "could not create a session",
                  cause,
                }),
            ),
          );
        return yield* HttpServerResponse.redirect("/", { status: 302, headers: NO_STORE }).pipe(
          HttpServerResponse.setCookie(sessions.cookieName, issued.sessionToken, {
            ...cookieOptions,
            expires: DateTime.toDate(issued.response.expiresAt),
          }),
          Effect.orDie,
        );
      });

      return yield* signIn.pipe(
        Effect.catchTags({ SsoSignInError: signInFailed }),
        Effect.flatMap(HttpServerResponse.expireCookie(transactionCookie, cookieOptions)),
        Effect.orDie,
      );
    }),
  );

export const layer = Layer.unwrap(
  Effect.map(Sso.Sso, (sso) => Layer.mergeAll(startRoute(sso), callbackRoute(sso))),
);
