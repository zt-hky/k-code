import type { ProviderOptionSelection } from "@t3tools/contracts/model";
import { OMP_ACCOUNT_AUTOMATIC, OMP_ACCOUNT_OPTION_ID } from "@t3tools/contracts/ompControl";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { rememberModelOptions, withRememberedModelOptions } from "./modelOptionMemory.ts";
import {
  carryAccountOption,
  readAccountSelector,
  resolveServingAccount,
  threadAccountChoice,
  withAccountOption,
  withoutAccountSelection,
} from "./sessionPin.ts";

const accounts = [
  { nativeProvider: "anthropic", email: "a@x.com", nativeAccountId: "acc-a", credentialPin: "h-a" },
  { nativeProvider: "anthropic", email: "b@x.com", nativeAccountId: "acc-b", credentialPin: "h-b" },
  {
    nativeProvider: "openai-codex",
    email: "b@x.com",
    nativeAccountId: "acc-c",
    credentialPin: "h-c",
  },
];

const instanceId = ProviderInstanceId.make("omp");
const account = (value: string) => ({ id: OMP_ACCOUNT_OPTION_ID, value });
const selection = (model: string, options?: ReadonlyArray<ProviderOptionSelection>) => ({
  instanceId,
  model,
  ...(options === undefined ? {} : { options }),
});

describe("resolveServingAccount", () => {
  it("prefers the chosen account, matched within the upstream by email or account id", () => {
    const choice = { upstream: "anthropic", selector: "B@x.com", credentialPin: "h-a" };
    expect(resolveServingAccount(accounts, choice)).toEqual({ account: accounts[1], chosen: true });
    expect(resolveServingAccount(accounts, { ...choice, selector: "acc-a" })?.account).toBe(
      accounts[0],
    );
  });

  it("does not match a chosen email against another upstream's account", () => {
    const choice = { upstream: "openai-codex", selector: "a@x.com", credentialPin: undefined };
    expect(resolveServingAccount(accounts, choice)).toEqual({
      account: accounts[2],
      chosen: false,
    });
    expect(
      resolveServingAccount(accounts, { ...choice, upstream: "anthropic", selector: "acc-c" }),
    ).toBeUndefined();
  });

  it("falls back to omp's record, then to the only account, and otherwise names none", () => {
    const recorded = { upstream: "anthropic", selector: undefined, credentialPin: "h-b" };
    expect(resolveServingAccount(accounts, recorded)).toEqual({
      account: accounts[1],
      chosen: false,
    });
    expect(resolveServingAccount(accounts, { ...recorded, credentialPin: undefined })).toBe(
      undefined,
    );
    expect(
      resolveServingAccount(accounts, {
        upstream: "openai-codex",
        selector: undefined,
        credentialPin: undefined,
      })?.account,
    ).toBe(accounts[2]);
    expect(
      resolveServingAccount(accounts, {
        upstream: null,
        selector: "a@x.com",
        credentialPin: "h-a",
      }),
    ).toBeUndefined();
  });
});

describe("the account option", () => {
  it("reads Automatic as no account", () => {
    expect(readAccountSelector([account(OMP_ACCOUNT_AUTOMATIC)])).toBeUndefined();
    expect(readAccountSelector([account("a@x.com")])).toBe("a@x.com");
  });

  it("is carried across models of the same upstream and dropped for another", () => {
    const pinned = selection("anthropic/sonnet", [account("a@x.com")]);
    expect(carryAccountOption(pinned, selection("anthropic/opus")).options).toEqual([
      account("a@x.com"),
    ]);
    expect(carryAccountOption(pinned, selection("openai-codex/gpt")).options).toBeUndefined();
    expect(
      carryAccountOption(pinned, selection("anthropic/opus", [account("b@x.com")])).options,
    ).toEqual([account("b@x.com")]);
  });

  it("keeps the other options when it is set or cleared", () => {
    const effort = { id: "effort", value: "high" };
    expect(withAccountOption([effort], "a@x.com")).toEqual([effort, account("a@x.com")]);
    expect(withAccountOption([effort, account("a@x.com")], undefined)).toEqual([effort]);
    expect(withAccountOption([account("a@x.com")], undefined)).toBeUndefined();
  });

  it("never reaches sticky defaults or remembered per-model options", () => {
    const pinned = selection("anthropic/sonnet", [
      account("a@x.com"),
      { id: "effort", value: "low" },
    ]);
    expect(withoutAccountSelection(pinned).options).toEqual([{ id: "effort", value: "low" }]);
    expect(withoutAccountSelection(selection("anthropic/sonnet", [account("a@x.com")]))).toEqual(
      selection("anthropic/sonnet"),
    );
    expect(rememberModelOptions({}, selection("anthropic/sonnet", [account("a@x.com")]))).toEqual(
      {},
    );
    const memory = rememberModelOptions({}, pinned);
    expect(memory[instanceId]?.["anthropic/sonnet"]).toEqual([{ id: "effort", value: "low" }]);
  });

  it("survives restoring remembered traits", () => {
    const memory = rememberModelOptions(
      {},
      selection("anthropic/sonnet", [{ id: "effort", value: "low" }]),
    );
    const restored = withRememberedModelOptions(
      memory,
      selection("anthropic/sonnet", [account("a@x.com")]),
    );
    expect(restored.options).toEqual([{ id: "effort", value: "low" }, account("a@x.com")]);
  });
});

describe("threadAccountChoice", () => {
  it("reads the upstream, the chosen account and omp's recorded hash", () => {
    expect(
      threadAccountChoice({
        selection: selection("anthropic/sonnet", [account("a@x.com")]),
        providerThread: {
          nativeMetadata: {
            accountPins: { anthropic: { hash: "h-b", recordedAt: "2026-11-01T03:00:00.000Z" } },
          },
        },
      }),
    ).toEqual({ upstream: "anthropic", selector: "a@x.com", credentialPin: "h-b" });
    expect(threadAccountChoice({ selection: null, providerThread: undefined })).toEqual({
      upstream: null,
      selector: undefined,
      credentialPin: undefined,
    });
  });
});
