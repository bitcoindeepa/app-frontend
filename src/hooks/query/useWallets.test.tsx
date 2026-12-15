// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, waitFor } from "@testing-library/react";
import { telegramPlatform, webPlatform } from "@/test/platform";
import { createTestQueryClient, failure, renderHookWithClient } from "@/test/render";
import { API, backend, failWith, server, startBackend } from "@/test/server";
import { http, HttpResponse } from "msw";
import { signInWeb } from "@/test/session";
import type { Platform } from "@/platform/types";
import { FetchyError } from "@/lib/fetchy";
import {
  getWalletMismatchAt,
  resetWalletMismatch,
  WALLET_MISMATCH_MESSAGE,
  walletSwitched,
} from "@/lib/wallet-mismatch";
import { queryKeys } from "@/lib/query-keys";
import { useCreateBuyLink } from "@/hooks/query/useBuy";
import { useSellQuote } from "@/hooks/query/useSell";
import {
  isWalletQuery,
  useRefreshOnWalletMismatch,
  useSelectWallet,
  useWalletAtOpen,
  useWalletLoading,
  type WalletList,
} from "@/hooks/query/useWallets";

const platform = vi.hoisted(() => ({ current: null as unknown as Platform }));
vi.mock("@/platform", () => ({ usePlatform: () => platform.current }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

startBackend();

const TG = { id: "w_tg", kind: "telegram" as const, label: "@main_account" };
const WEB = { id: "w_web", kind: "web" as const, label: "Web wallet" };
const list = (selected: string): WalletList => ({
  wallets: [TG, WEB].map((w) => ({ ...w, selected: w.id === selected })),
  selected_wallet_id: selected,
});

beforeEach(async () => {
  resetWalletMismatch();
  platform.current = webPlatform();
  await signInWeb();
  backend("GET", "/user/me", { id: "m1", wallet_status: "ready", wallet: TG });
});

describe("useWalletAtOpen", () => {
  it("takes the wallet shown when it opens, and keeps it while open", async () => {
    let selected = "w_tg";
    backend("GET", "/wallets", () => list(selected));
    const { result, queryClient, rerender } = renderHookWithClient(
      ({ open }: { open: boolean }) => useWalletAtOpen(open),
      { initialProps: { open: true } }
    );
    await waitFor(() => expect(result.current?.id).toBe("w_tg"));

    // Another tab switched: this tab reads it again (on focus), but the form
    // the user filled in still names the wallet it showed
    selected = "w_web";
    await act(() => queryClient.refetchQueries({ queryKey: queryKeys.wallets }));
    expect(result.current?.id).toBe("w_tg");

    // Opened again: the wallet as it is now
    rerender({ open: false });
    expect(result.current).toBeUndefined();
    rerender({ open: true });
    await waitFor(() => expect(result.current?.id).toBe("w_web"));
  });

  it("takes the wallet again after a 409 wallet_mismatch, once it's read again", async () => {
    let selected = "w_tg";
    backend("GET", "/wallets", () => list(selected));
    const { result } = renderHookWithClient(() => {
      useRefreshOnWalletMismatch();
      return useWalletAtOpen(true);
    });
    await waitFor(() => expect(result.current?.id).toBe("w_tg"));

    selected = "w_web";
    backend("POST", "/sell/quote", failWith(409, "Wallet mismatch", "wallet_mismatch"));
    const { result: quote } = renderHookWithClient(() => useSellQuote("w_tg"));
    const error = await failure<FetchyError>(() => quote.current.mutateAsync(1000));

    expect(error.message).toBe(WALLET_MISMATCH_MESSAGE);
    expect(getWalletMismatchAt()).not.toBeNull();
    await waitFor(() => expect(result.current?.id).toBe("w_web"));
  });

  it("takes the new wallet after a switch in this tab", async () => {
    backend("GET", "/wallets", list("w_tg"));
    backend("POST", "/wallets/select", list("w_web"));
    const { result } = renderHookWithClient(() => ({
      shown: useWalletAtOpen(true),
      select: useSelectWallet(),
    }));
    await waitFor(() => expect(result.current.shown?.id).toBe("w_tg"));

    await act(() => result.current.select.mutateAsync("w_web"));

    await waitFor(() => expect(result.current.shown?.id).toBe("w_web"));
  });

  it("is unknown until the wallet is read after a change", () => {
    backend("GET", "/wallets", list("w_tg"));
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.wallets, list("w_tg"), { updatedAt: 1 });
    act(() => walletSwitched());
    const { result } = renderHookWithClient(() => useWalletAtOpen(true), { queryClient });
    expect(result.current).toBeUndefined();
  });
});

describe("after a wallet change", () => {
  it("knows which queries are a wallet's", () => {
    expect(isWalletQuery(queryKeys.walletSummary)).toBe(true);
    expect(isWalletQuery(queryKeys.transactions("m1"))).toBe(true);
    expect(isWalletQuery(queryKeys.sellOrder("s1"))).toBe(true);
    expect(isWalletQuery(queryKeys.p2pMe)).toBe(true);
    expect(isWalletQuery(queryKeys.subscriptionCurrent)).toBe(true);
    // The member's own
    expect(isWalletQuery(queryKeys.sellPrice)).toBe(false);
    expect(isWalletQuery(queryKeys.kycStatus)).toBe(false);
    expect(isWalletQuery(queryKeys.bankAccounts)).toBe(false);
    expect(isWalletQuery(queryKeys.userMe)).toBe(false);
  });

  it("a switch drops the old wallet's data at once (no old balance while the new one loads)", async () => {
    backend("POST", "/wallets/select", list("w_web"));
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.walletSummary, { total_balance: 5_000 });
    queryClient.setQueryData(queryKeys.sellPrice, { rate: 1 });
    const { result } = renderHookWithClient(() => useSelectWallet(), { queryClient });

    await act(() => result.current.mutateAsync("w_web"));

    expect(queryClient.getQueryData(queryKeys.walletSummary)).toBeUndefined();
    // The member's data stays (read again in the background)
    expect(queryClient.getQueryData(queryKeys.sellPrice)).toEqual({ rate: 1 });
    expect(queryClient.getQueryData(queryKeys.wallets)).toEqual(list("w_web"));
  });

  it("a 409 wallet_mismatch drops the old wallet's data", async () => {
    backend("POST", "/buy/payhere-link", failWith(409, "Wallet mismatch", "wallet_mismatch"));
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.walletSummary, { total_balance: 5_000 });
    const { result } = renderHookWithClient(
      () => {
        useRefreshOnWalletMismatch();
        return useCreateBuyLink("w_tg");
      },
      { queryClient }
    );

    await failure(() => result.current.mutateAsync(5_000));

    await waitFor(() => expect(queryClient.getQueryData(queryKeys.walletSummary)).toBeUndefined());
  });
});

describe("money requests name the wallet on screen", () => {
  it("a purchase", async () => {
    const links = backend("POST", "/buy/payhere-link", { link: "https://pay", order_id: "o1" });
    const { result } = renderHookWithClient(() => useCreateBuyLink("w_tg"));
    await act(() => result.current.mutateAsync(5_000));
    expect(links[0].body).toEqual({ amount_lkr: 5_000, wallet_id: "w_tg" });
  });

  it("a sale's quote", async () => {
    const quotes = backend("POST", "/sell/quote", { id: "s1" });
    const { result } = renderHookWithClient(() => useSellQuote("w_web"));
    await act(() => result.current.mutateAsync(1_000));
    expect(quotes[0].body).toEqual({ sats: 1_000, wallet_id: "w_web" });
  });

  it("leaves it out while the wallet is unknown (Mini App, one wallet)", async () => {
    const quotes = backend("POST", "/sell/quote", { id: "s1" });
    const { result } = renderHookWithClient(() => useSellQuote(undefined));
    await act(() => result.current.mutateAsync(1_000));
    expect(quotes[0].body).toEqual({ sats: 1_000 });
  });
});

describe("useWalletLoading (web confirm buttons wait for the wallet)", () => {
  /** GET /wallets answers only once `release` is called */
  function heldWallets(answer: WalletList) {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get(`${API}/wallets`, async () => {
        await gate;
        return HttpResponse.json(answer);
      })
    );
    return () => release();
  }
  const useShownAndLoading = () => {
    const shown = useWalletAtOpen(true);
    return { shown, loading: useWalletLoading(shown) };
  };

  it("is loading until the wallet is read, then not", async () => {
    backend("GET", "/user/me", { id: "m1", wallet_status: "ready" });
    const release = heldWallets(list("w_web"));
    const { result } = renderHookWithClient(useShownAndLoading);

    expect(result.current.loading).toBe(true);
    release();
    await waitFor(() => expect(result.current.shown?.id).toBe("w_web"));
    expect(result.current.loading).toBe(false);
  });

  it("doesn't wait for a member without a wallet (the request asks them to set one up)", async () => {
    backend("GET", "/user/me", { id: "m1", wallet_status: "none" });
    backend("GET", "/wallets", { wallets: [], selected_wallet_id: null });
    const { result } = renderHookWithClient(useShownAndLoading);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.shown).toBeUndefined();
  });

  it("doesn't wait forever when the reads fail", async () => {
    backend("GET", "/user/me", failWith(500, "down"));
    backend("GET", "/wallets", failWith(500, "down"));
    const { result } = renderHookWithClient(useShownAndLoading);

    await waitFor(() => expect(result.current.loading).toBe(false));
  });

  it("never in the Mini App", () => {
    platform.current = telegramPlatform();
    heldWallets(list("w_tg"));
    const { result } = renderHookWithClient(useShownAndLoading);

    expect(result.current.loading).toBe(false);
  });
});
