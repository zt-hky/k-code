import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageAccount } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { expect, it } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { UsageAccounts } from "./UsageAccounts";

const now = Date.parse("2026-01-01T00:00:00.000Z");
const checkedAt = "2026-01-01T00:00:00.000Z";

function account(
  id: string,
  email: string,
  extra: Partial<ServerProviderUsageAccount> = {},
): ServerProviderUsageAccount {
  return {
    id,
    driver: ProviderDriverKind.make("claudeAgent"),
    nativeProvider: "anthropic",
    email,
    usageLimits: {
      checkedAt,
      windows: [
        {
          id: "five_hour",
          kind: "session",
          label: "5 Hour",
          usedPercent: 40,
          resetsAt: "2026-01-01T03:00:00.000Z",
          windowDurationMins: 300,
        },
      ],
    },
    ...extra,
  };
}

function omp(accounts: ServerProviderUsageAccount[]): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make("ohmypi"),
    driver: ProviderDriverKind.make("ohmypi"),
    displayName: "Oh My Pi",
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimitAccounts: accounts,
  };
}

it("shows one card for an account on two machines and keeps a blocked account listed", async () => {
  const blocked = account("b", "ben@example.com", {
    access: { state: "org_rejected" },
    usageLimits: { checkedAt, windows: [] },
  });
  const machine = (label: string) => ({
    entry: { target: { label } },
    serverConfig: { providers: [omp([account("a", "ann@example.com"), blocked])] },
  });
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsageAccounts
        now={now}
        view="accounts"
        onViewChange={() => undefined}
        sort="attention"
        onSortChange={() => undefined}
        density="comfortable"
        onDensityChange={() => undefined}
        hiddenDrivers={new Set()}
        presentations={
          new Map([
            [EnvironmentId.make("pc01"), machine("pc01")],
            [EnvironmentId.make("laptop"), machine("laptop")],
          ])
        }
      />
    </RegistryContext.Provider>,
  );

  await expect.element(screen.getByText("ann", { exact: true })).toBeVisible();
  expect(screen.container.querySelectorAll("li")).toHaveLength(2);
  await expect.element(screen.getByText("No seat")).toBeVisible();
  await expect.element(screen.getByRole("img", { name: /5 hours: 60% left/ })).toBeVisible();
});
