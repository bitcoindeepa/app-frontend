"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import { useUserMe } from "@/hooks/query/useUserMe";
import fetchy from "@/lib/fetchy";
import { queryKeys } from "@/lib/query-keys";
import {
  clearWalletRequired,
  getServerWalletRequiredAt,
  getWalletRequiredAt,
  subscribeWalletSetup,
  walletSetupNeeded,
} from "@/lib/wallet-setup";
import {
  fetchedSinceChange,
  getServerWalletEpoch,
  getServerWalletMismatchAt,
  getWalletEpoch,
  getWalletMismatchAt,
  subscribeWalletEpoch,
  walletSwitched,
} from "@/lib/wallet-mismatch";
import { usePlatform } from "@/platform";

/**
 * One of the member's wallets: one per Telegram account (`label` is its
 * @username), and an optional web wallet ("Web wallet"). KYC, bank accounts
 * and limits are the member's; balances, history and plans are a wallet's.
 */
export interface WalletView {
  id: string;
  kind: "telegram" | "web";
  label: string;
}

/** GET /wallets, POST /wallets/select, POST /wallets/web */
export interface WalletList {
  /** primary: the wallet records from before wallets (no wallet id) belong to */
  wallets: (WalletView & { selected: boolean; primary?: boolean })[];
  /** null: none yet ("Set up your wallet") */
  selected_wallet_id: string | null;
}

export function useWallets() {
  const isAuthed = useSession().status === "authenticated";
  return useQuery({
    queryKey: queryKeys.wallets,
    queryFn: () => fetchy.get<WalletList>("/wallets"),
    enabled: isAuthed,
  });
}

/**
 * What belongs to one wallet (balance, history, plan, P2P, sales and
 * purchases). The rest (prices, KYC, bank accounts, passkeys) is the member's.
 */
const WALLET_QUERY_ROOTS: readonly (readonly string[])[] = [
  queryKeys.walletSummary,
  ["transactions"],
  ["bot-transactions"],
  queryKeys.subscriptionCurrent,
  queryKeys.sellOrders,
  ["buy", "orders"],
  queryKeys.p2pMe,
  ["p2p", "transfers"],
];

export const isWalletQuery = (key: QueryKey): boolean =>
  WALLET_QUERY_ROOTS.some((root) => root.every((part, i) => key[i] === part));

/**
 * The wallet changed under this tab: drop what belongs to the old one
 * (resetQueries, so its balance can't show while the new one loads) and read
 * the rest again. `keepWallets`: the wallet list is already the new one.
 */
function refreshForWallet(queryClient: QueryClient, keepWallets: boolean) {
  void queryClient.resetQueries({ predicate: (q) => isWalletQuery(q.queryKey) });
  void queryClient.invalidateQueries({
    predicate: (q) =>
      !isWalletQuery(q.queryKey) && !(keepWallets && q.queryKey[0] === queryKeys.wallets[0]),
  });
}

/** After a switch in this tab: everything on screen is the new wallet's */
function walletChanged(queryClient: QueryClient, list: WalletList) {
  walletSwitched();
  // The answer to the switch: as new as the change itself
  queryClient.setQueryData(queryKeys.wallets, list, { updatedAt: getWalletEpoch() });
  clearWalletRequired();
  refreshForWallet(queryClient, true);
}

/**
 * Once in the app: a request answered 409 wallet_mismatch (another tab
 * switched wallet). Read the wallet again so the screen shows the current one.
 */
export function useRefreshOnWalletMismatch() {
  const queryClient = useQueryClient();
  const mismatchAt = useSyncExternalStore(
    subscribeWalletEpoch,
    getWalletMismatchAt,
    getServerWalletMismatchAt
  );
  useEffect(() => {
    if (mismatchAt !== null) refreshForWallet(queryClient, false);
  }, [mismatchAt, queryClient]);
}

/**
 * The wallet this session works with, as this tab last read it (Mini App: its
 * Telegram account's; web: the selected one). undefined while unknown, or
 * when what was read is older than the last change under this tab.
 */
export function useSessionWallet(): WalletView | undefined {
  // Render again on every change: what was read before it no longer counts
  useSyncExternalStore(subscribeWalletEpoch, getWalletEpoch, getServerWalletEpoch);
  const { data: list, dataUpdatedAt: listAt } = useWallets();
  const { data: me, dataUpdatedAt: meAt } = useUserMe();
  if (list && fetchedSinceChange(listAt)) {
    const selected = list.wallets.find((w) => w.id === list.selected_wallet_id);
    if (selected) return { id: selected.id, kind: selected.kind, label: selected.label };
  }
  if (me?.wallet && fetchedSinceChange(meAt)) return me.wallet;
  return undefined;
}

/**
 * The wallet a screen or sheet works with: taken when it opens (or when the
 * wallet is first known), and kept while it stays open, so a refetch can't
 * swap the wallet under a form the user filled in. Taken again after a
 * switch or a 409 wallet_mismatch. Money requests send its id (`wallet_id`).
 */
export function useWalletAtOpen(open: boolean): WalletView | undefined {
  const current = useSessionWallet();
  const epoch = useSyncExternalStore(subscribeWalletEpoch, getWalletEpoch, getServerWalletEpoch);
  const [held, setHeld] = useState<{ open: boolean; epoch: number; wallet?: WalletView }>(() => ({
    open,
    epoch,
    wallet: open ? current : undefined,
  }));
  let next = held;
  if (held.open !== open || held.epoch !== epoch) {
    next = { open, epoch, wallet: open ? current : undefined };
  }
  if (open && !next.wallet && current) next = { ...next, wallet: current };
  if (next !== held) setHeld(next);
  return open ? next.wallet : undefined;
}

/**
 * Web: true while the wallet a screen shows (useWalletAtOpen) is still being
 * read. Its confirm button waits, so a cold start can't send a money request
 * without `wallet_id` (the backend would answer 409 wallet_mismatch for a
 * member with several wallets). Not when the member has no wallet yet
 * (the request answers wallet_required: "Set up your wallet"), nor when the
 * reads failed (the request then explains itself). The Mini App: never.
 */
export function useWalletLoading(shown: WalletView | undefined): boolean {
  const web = usePlatform().kind === "web";
  const wallets = useWallets();
  const me = useUserMe();
  if (!web || shown) return false;
  if (me.data?.wallet_status === "none") return false;
  const reading = (q: { isFetching: boolean; isPending: boolean; isError: boolean }) =>
    q.isFetching || (q.isPending && !q.isError);
  return reading(wallets) || reading(me);
}

/** Web only: work with another of their wallets */
export function useSelectWallet() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (walletId: string) =>
      fetchy.post<WalletList>("/wallets/select", { wallet_id: walletId }),
    onSuccess: (list) => walletChanged(queryClient, list),
  });
}

/** Web only: "Use a web wallet". Makes it (once; repeats get the same one) and selects it */
export function useCreateWebWallet() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => fetchy.post<WalletList>("/wallets/web", {}),
    onSuccess: (list) => walletChanged(queryClient, list),
  });
}

/** Whether to show "Set up your wallet" (lib/wallet-setup.ts) */
export function useWalletSetupNeeded(): boolean {
  const web = usePlatform().kind === "web";
  const queryClient = useQueryClient();
  const { data: me, dataUpdatedAt } = useUserMe();
  const requiredAt = useSyncExternalStore(
    subscribeWalletSetup,
    getWalletRequiredAt,
    getServerWalletRequiredAt
  );
  // A 409 wallet_required: read /user/me again (it may have changed elsewhere)
  useEffect(() => {
    if (requiredAt !== null) void queryClient.invalidateQueries({ queryKey: queryKeys.userMe });
  }, [requiredAt, queryClient]);
  return walletSetupNeeded({
    web,
    walletStatus: me?.wallet_status,
    meUpdatedAt: me ? dataUpdatedAt : 0,
    requiredAt,
  });
}

/** The member's open wallets (empty while unknown) */
export function useWalletList(): WalletView[] {
  return useWallets().data?.wallets ?? [];
}

/** On an approval: which wallet the money leaves from */
export const walletFromText = (wallet: WalletView): string =>
  wallet.kind === "web" ? "From your web wallet" : `From ${wallet.label}`;
