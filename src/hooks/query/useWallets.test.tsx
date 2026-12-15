// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, waitFor } from "@testing-library/react";
import { telegramPlatform, webPlatform } from "@/test/platform";
import { createTestQueryClient, renderHookWithClient } from "@/test/render";
import { backend, startBackend } from "@/test/server";
import { signInMiniApp, signInWeb } from "@/test/session";
import type { Platform } from "@/platform/types";
import { queryKeys } from "@/lib/query-keys";
import { getWalletPick, withWallet } from "@/lib/wallet-pick";
import { useSellQuote } from "@/hooks/query/useSell";
import {
  isWalletQuery,
  selectWallet,
  useCreateWebWallet,
  useResetOnWalletPick,
  useSessionWallet,
  useWallets,
  type WalletList,
} from "@/hooks/query/useWallets";

const platform = vi.hoisted(() => ({ current: null as unknown as Platform }));
vi.mock("@/platform", () => ({ usePlatform: () => platform.current }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

startBackend();

const TG = { id: "w_tg", kind: "telegram" as const, label: "@main_account" };
const WEB = { id: "w_web", kind: "web" as const, label: "Web wallet" };
const list = (selected: string): WalletList => ({
  wallets: [TG, WEB].map((w) => ({ ...w, selected: w.id === selected, primary: w.id === "w_tg" })),
  selected_wallet_id: selected,
});

beforeEach(async () => {
  sessionStorage.clear();
  localStorage.clear();
  platform.current = webPlatform();
  await signInWeb();
  backend("GET", "/user/me", { id: "m1", wallet_status: "ready", wallet: TG });
});

describe("which queries are a wallet's", () => {
  it("knows them", () => {
    expect(isWalletQuery(queryKeys.walletSummary)).toBe(true);
    expect(isWalletQuery(queryKeys.transactions("m1"))).toBe(true);
    expect(isWalletQuery(queryKeys.sellOrder("s1"))).toBe(true);
    expect(isWalletQuery(queryKeys.p2pMe)).toBe(true);
    expect(isWalletQuery(queryKeys.subscriptionCurrent)).toBe(true);
    // The member's own
    expect(isWalletQuery(queryKeys.sellPrice)).toBe(false);
    expect(isWalletQuery(queryKeys.kycStatus)).toBe(false);
    expect(isWalletQuery(queryKeys.bankAccounts)).toBe(false);
  });
});

describe("this tab's wallet", () => {
  it("is the one the backend answers for (the first wallet with no pick)", async () => {
    const reads = backend("GET", "/wallets", list("w_tg"));
    const { result } = renderHookWithClient(() => useSessionWallet());

    await waitFor(() => expect(result.current?.id).toBe("w_tg"));
    expect(reads[0].headers.get("X-Wallet-Id")).toBeNull();
  });

  it("a switch keeps the pick for this tab (and new tabs) and reads the new wallet with it", async () => {
    const reads = backend("GET", "/wallets", () =>
      list(getWalletPick() === "w_web" ? "w_web" : "w_tg")
    );
    const { result } = renderHookWithClient(() => {
      useResetOnWalletPick();
      return useSessionWallet();
    });
    await waitFor(() => expect(result.current?.id).toBe("w_tg"));

    act(() => selectWallet("w_web"));

    await waitFor(() => expect(result.current?.id).toBe("w_web"));
    expect(sessionStorage.getItem("bd:wallet")).toBe("w_web");
    expect(localStorage.getItem("bd:last-wallet")).toBe("w_web");
    expect(reads.at(-1)?.headers.get("X-Wallet-Id")).toBe("w_web");
  });

  it("a switch drops the old wallet's data at once; the member's own stays", async () => {
    const queryClient = createTestQueryClient();
    const oldSummary = withWallet(queryKeys.walletSummary);
    queryClient.setQueryData(oldSummary, { total_balance: 5_000 });
    queryClient.setQueryData(queryKeys.sellPrice, { rate: 1 });
    renderHookWithClient(() => useResetOnWalletPick(), { queryClient });

    act(() => selectWallet("w_web"));

    expect(queryClient.getQueryData(oldSummary)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.sellPrice)).toEqual({ rate: 1 });
    // The new wallet's data lives under its own key
    expect(withWallet(queryKeys.walletSummary)).toEqual(["wallet-summary", "w_web"]);
  });

  it("money requests carry no wallet field: the header names it", async () => {
    act(() => selectWallet("w_web"));
    const quotes = backend("POST", "/sell/quote", { id: "s1" });
    const { result } = renderHookWithClient(() => useSellQuote());

    await act(() => result.current.mutateAsync(1_000));

    expect(quotes[0].body).toEqual({ sats: 1_000 });
    expect(quotes[0].headers.get("X-Wallet-Id")).toBe("w_web");
  });

  it("Use a web wallet: the new wallet becomes this tab's", async () => {
    backend("POST", "/wallets/web", list("w_web"));
    const { result, queryClient } = renderHookWithClient(() => useCreateWebWallet());

    await act(() => result.current.mutateAsync());

    expect(getWalletPick()).toBe("w_web");
    expect(queryClient.getQueryData(withWallet(queryKeys.wallets))).toEqual(list("w_web"));
  });

  it("the Mini App sends no wallet: it is its Telegram account's", async () => {
    platform.current = telegramPlatform();
    await signInMiniApp();
    sessionStorage.setItem("bd:wallet", "w_web");
    const reads = backend("GET", "/wallets", list("w_tg"));
    const { result } = renderHookWithClient(() => useWallets());

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(reads[0].headers.get("X-Wallet-Id")).toBeNull();
  });
});
