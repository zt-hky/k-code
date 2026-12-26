import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { UsageLimitsReport } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { render } from "../../../test/render";
import { ComposerBannerStack } from "./ComposerBannerStack";
import { usageLimitsBannerItem } from "./ComposerUsageLimits";
import { isSessionPinCommand } from "@t3tools/client-runtime/sessionPin";
import { useUsageLimitsPanel } from "./useUsageLimitsPanel";

const environmentId = EnvironmentId.make("env-1");
const instanceId = ProviderInstanceId.make("ohmypi");
const driver = ProviderDriverKind.make("ohmypi");
const checkedAt = "2026-01-01T00:00:00.000Z";
const limits = { checkedAt, windows: [] };

function account(nativeProvider: string, email: string): UsageLimitsReport["accounts"][number] {
  return {
    id: `${nativeProvider}:${email}`,
    driver,
    label: email,
    email,
    nativeProvider,
    nativeAccountId: `${nativeProvider}-id`,
    instanceId,
    limits,
  };
}

const report: UsageLimitsReport = {
  createdAt: checkedAt,
  accounts: [account("anthropic", "a@example.com"), account("openai-codex", "b@example.com")],
  notices: [],
};

it("offers the account choice only for the current model's upstream", async () => {
  const onChoose = vi.fn();
  await using screen = await render(
    <ComposerBannerStack
      items={[
        usageLimitsBannerItem("usage", report, environmentId, () => {}, {
          upstream: "anthropic",
          selected: undefined,
          onChoose,
        }),
      ]}
    />,
  );

  const buttons = screen.getByRole("button", { name: "Use for this thread" });
  await expect.element(buttons).toBeInTheDocument();
  expect(
    [...screen.container.querySelectorAll("button")].filter(
      (button) => button.getAttribute("aria-label") === "Use for this thread",
    ),
  ).toHaveLength(1);
  await buttons.click();
  expect(onChoose).toHaveBeenCalledWith("a@example.com");
});

it("marks the account the thread already uses and does not offer it again", async () => {
  await using screen = await render(
    <ComposerBannerStack
      items={[
        usageLimitsBannerItem("usage", report, environmentId, () => {}, {
          upstream: "anthropic",
          selected: "A@example.com",
          onChoose: vi.fn(),
        }),
      ]}
    />,
  );
  await expect.element(screen.getByRole("button", { name: "Used by this thread" })).toBeDisabled();
});

it("recognizes only the bare session pin command", () => {
  expect(isSessionPinCommand("/session pin")).toBe(true);
  expect(isSessionPinCommand("  /Session   pin ")).toBe(true);
  expect(isSessionPinCommand("/session pin a@example.com")).toBe(false);
});

const hubProvider = {
  instanceId,
  driver,
  enabled: true,
  installed: true,
  auth: { status: "authenticated" },
  usageLimits: limits,
  usageLimitAccounts: [
    {
      id: "anthropic:a@example.com",
      driver: ProviderDriverKind.make("claudeAgent"),
      nativeProvider: "anthropic",
      email: "a@example.com",
      usageLimits: limits,
    },
  ],
} as unknown as ServerProvider;

function PanelHarness({ model }: { readonly model: string }) {
  const panel = useUsageLimitsPanel({
    environmentId,
    providerEnvironmentId: environmentId,
    threadKey: "thread",
    panelKey: "key",
    providerInstanceId: instanceId,
    model,
    providerDriver: driver,
    providers: [hubProvider],
    sources: [],
    modelSlug: model,
    chosenAccount: undefined,
    onChooseAccount: () => {},
  });
  return (
    <>
      <button type="button" onClick={() => panel.open({ pinnableOnly: true })}>
        open
      </button>
      <span data-testid="offered">{String(panel.sessionPinOffered)}</span>
      {panel.banner ? <ComposerBannerStack items={[panel.banner]} /> : null}
    </>
  );
}

it("offers bare /session pin when the model's upstream has hub accounts", async () => {
  await using screen = await render(<PanelHarness model="anthropic/claude-sonnet-5-5" />);
  expect(screen.getByTestId("offered").element().textContent).toBe("true");
  await screen.getByRole("button", { name: "open" }).click();
  await expect
    .element(screen.getByRole("button", { name: "Use for this thread" }))
    .toBeInTheDocument();
});

it("does not offer bare /session pin for an upstream without hub accounts", async () => {
  await using screen = await render(<PanelHarness model="openai-codex/gpt-6-sol" />);
  expect(screen.getByTestId("offered").element().textContent).toBe("false");
});
