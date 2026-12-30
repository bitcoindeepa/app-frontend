// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { userMe } from "@/test/fixtures";
import { setPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, failWith, startBackend } from "@/test/server";
import { signInWeb, signOut } from "@/test/session";
import fetchy from "@/lib/fetchy";
import { clearWalletRequired } from "@/lib/wallet-setup";
import { WalletSetupSheet } from "@/components/dashboard/wallet/WalletSetup";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

startBackend();

const HEADING = "Choose your wallet first";

beforeEach(async () => {
  signOut();
  clearWalletRequired();
  setPlatform(webPlatform());
  await signInWeb();
  backend("POST", "/user/telegram-link-ticket", { start_param: null });
});

/** A money action, before they chose a wallet */
const buy = () =>
  act(async () => {
    await fetchy.post("/buy/checkout", { amount: 1000 }).catch(() => undefined);
  });

describe("WalletSetupSheet", () => {
  it("opens when a money action answers 409 wallet_required", async () => {
    backend("GET", "/user/me", userMe({ wallet_status: "none", wallet: null }));
    backend("POST", "/buy/checkout", failWith(409, "Set up your wallet first", "wallet_required"));
    renderScreen(<WalletSetupSheet />);
    // Not by itself: the wallet's card asks first
    expect(screen.queryByRole("heading", { name: HEADING })).toBeNull();

    await buy();
    expect(await screen.findByRole("heading", { name: HEADING })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Use a web wallet" })).toBeTruthy();
  });

  it("Use a web wallet makes it and closes", async () => {
    let status: "none" | "ready" = "none";
    backend("GET", "/user/me", () => userMe({ wallet_status: status }));
    backend("POST", "/buy/checkout", failWith(409, "Set up your wallet first", "wallet_required"));
    const made = backend("POST", "/wallets/web", () => {
      status = "ready";
      return {
        wallets: [{ id: "w_web", kind: "web", label: "Web wallet", selected: true }],
        selected_wallet_id: "w_web",
      };
    });
    const { user } = renderScreen(<WalletSetupSheet />);
    await buy();
    await user.click(await screen.findByRole("button", { name: "Use a web wallet" }));
    await waitFor(() => expect(made).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("heading", { name: HEADING })).toBeNull());
  });

  it("says so when the web wallet can't be made, and stays", async () => {
    backend("GET", "/user/me", userMe({ wallet_status: "none" }));
    backend("POST", "/buy/checkout", failWith(409, "Set up your wallet first", "wallet_required"));
    backend(
      "POST",
      "/wallets/web",
      failWith(503, "Your wallet isn't ready yet. Try again in a minute.", "wallet_unavailable")
    );
    const { user } = renderScreen(<WalletSetupSheet />);
    await buy();
    await user.click(await screen.findByRole("button", { name: "Use a web wallet" }));
    expect(await screen.findByText("Couldn't make your wallet")).toBeTruthy();
    expect(screen.getByRole("heading", { name: HEADING })).toBeTruthy();
  });
});
