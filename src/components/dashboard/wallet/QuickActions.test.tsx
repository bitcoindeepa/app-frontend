// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderScreen } from "@/test/render";
import { SheetsProvider } from "@/components/dashboard/sheets";
import { QuickActions } from "@/components/dashboard/wallet/QuickActions";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
// NEXT_PUBLIC_DISABLE_SELL=true
vi.mock("@/lib/kill-switch", async (original) => ({
  ...(await original<typeof import("@/lib/kill-switch")>()),
  SELL_DISABLED: true,
}));

describe("QuickActions with selling paused", () => {
  it("shows a toast instead of opening the Sell sheet", async () => {
    const { user } = renderScreen(
      <SheetsProvider>
        <QuickActions />
      </SheetsProvider>
    );

    await user.click(screen.getByRole("button", { name: "Sell" }));

    expect(await screen.findByText("Selling is temporarily unavailable")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Buy or sell" })).toBeNull();
  });
});
