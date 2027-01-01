// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import { setPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { startBackend } from "@/test/server";
import BuyPage from "@/app/dashboard/buy/page";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const search = vi.hoisted(() => ({ value: new URLSearchParams() }));
const sheets = vi.hoisted(() => ({ openPurchase: vi.fn(), openTrade: vi.fn() }));
vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => search.value,
}));
vi.mock("@/components/dashboard/sheets", () => ({ useSheets: () => sheets }));

startBackend();

const ID = "0b5c9a52-7d1e-4a43-9f0e-2b6f1c8d3e4a";

beforeEach(() => {
  setPlatform(webPlatform());
  vi.clearAllMocks();
});

describe("/dashboard/buy?buy_order=", () => {
  it("opens the purchase as a sheet over the wallet, once", async () => {
    search.value = new URLSearchParams({ buy_order: ID });
    renderScreen(<BuyPage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith("/dashboard"));
    expect(sheets.openPurchase).toHaveBeenCalledExactlyOnceWith(ID, { cancelled: false });
    expect(sheets.openTrade).not.toHaveBeenCalled();
  });

  it("passes on a cancelled checkout", async () => {
    search.value = new URLSearchParams({ buy_order: ID, cancelled: "1" });
    renderScreen(<BuyPage />);
    await waitFor(() =>
      expect(sheets.openPurchase).toHaveBeenCalledExactlyOnceWith(ID, { cancelled: true })
    );
  });
});
