// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { sellOrder } from "@/test/fixtures";
import { setPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, startBackend } from "@/test/server";
import { signInWeb, signOut } from "@/test/session";
import { resetWalletMismatch } from "@/lib/wallet-mismatch";
import { RecentSales } from "@/components/dashboard/sell/RecentSales";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

startBackend();

const wallets = (selected: string) => ({
  wallets: [
    {
      id: "w_tg",
      kind: "telegram",
      label: "@main_account",
      selected: selected === "w_tg",
      primary: true,
    },
    { id: "w_web", kind: "web", label: "Web wallet", selected: selected === "w_web" },
  ],
  selected_wallet_id: selected,
});

const ORDERS = [
  sellOrder({ id: "s_tg", status: "COMPLETED", amountLkr: 1_111, walletId: "w_tg" }),
  sellOrder({ id: "s_web", status: "COMPLETED", amountLkr: 2_222, walletId: "w_web" }),
  // From before wallets: the primary wallet's (w_tg)
  sellOrder({ id: "s_old", status: "COMPLETED", amountLkr: 3_333, walletId: null }),
];

beforeEach(async () => {
  signOut();
  resetWalletMismatch();
  setPlatform(webPlatform());
  await signInWeb();
  backend("GET", "/user/me", { id: "m1", wallet_status: "ready" });
  backend("GET", "/sell/orders", ORDERS);
});

describe("RecentSales", () => {
  it("shows only the selected wallet's sales", async () => {
    backend("GET", "/wallets", wallets("w_web"));
    renderScreen(<RecentSales />);

    expect(await screen.findByText(/2,222/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/1,111/)).toBeNull());
    expect(screen.queryByText(/3,333/)).toBeNull();
  });

  it("puts sales from before wallets on the primary wallet", async () => {
    backend("GET", "/wallets", wallets("w_tg"));
    renderScreen(<RecentSales />);

    expect(await screen.findByText(/1,111/)).toBeTruthy();
    expect(screen.getByText(/3,333/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/2,222/)).toBeNull());
  });

  it("shows every sale while the wallet is unknown", async () => {
    const lists = backend("GET", "/wallets", () => Response.json({}, { status: 500 }));
    renderScreen(<RecentSales />);

    await waitFor(() => expect(lists.length).toBeGreaterThan(0));
    expect(await screen.findByText(/1,111/)).toBeTruthy();
    expect(screen.getByText(/2,222/)).toBeTruthy();
  });
});
