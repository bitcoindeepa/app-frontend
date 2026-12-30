"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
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
import { pickWallet, subscribeWalletPick, useWalletPick, withWallet } from "@/lib/wallet-pick";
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

/** GET /wallets, POST /wallets/web. `selected`: the wallet this request (this tab) works with */
export interface WalletList {
  /** primary: the wallet records from before wallets (no wallet id) belong to */
  wallets: (WalletView & { selected: boolean; primary?: boolean })[];
  /** null: none yet ("Set up your wallet") */
  selected_wallet_id: string | null;
}

export function useWallets() {
  useWalletPick();
  const isAuthed = useSession().status === "authenticated";
  return useQuery({
    queryKey: withWallet(queryKeys.wallets),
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
  ["p2p", "invoice"],
  ["p2p", "receive"],
];

export const isWalletQuery = (key: QueryKey): boolean =>
  WALLET_QUERY_ROOTS.some((root) => root.every((part, i) => key[i] === part));

/**
 * This tab picked another wallet (or lost its pick): drop what belonged to
 * the old one (resetQueries: its balance can't show while the new one loads).
 * The member's own data (prices, KYC, bank accounts, passkeys) stays.
 */
export function useResetOnWalletPick() {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      subscribeWalletPick(() => {
        // Its observers render again, on keys that end with the new pick (withWallet)
        void queryClient.resetQueries({
          predicate: (q) =>
            isWalletQuery(q.queryKey) ||
            q.queryKey[0] === queryKeys.userMe[0] ||
            q.queryKey[0] === queryKeys.wallets[0],
        });
      }),
    [queryClient]
  );
}

/**
 * The wallet this tab works with (Mini App: its Telegram account's; web: the
 * picked one, else the member's first). undefined while unknown.
 */
export function useSessionWallet(): WalletView | undefined {
  const { data: list } = useWallets();
  const { data: me } = useUserMe();
  const selected = list?.wallets.find((w) => w.id === list.selected_wallet_id);
  if (selected) return { id: selected.id, kind: selected.kind, label: selected.label };
  return me?.wallet ?? undefined;
}

/** Web only: work with another of their wallets, in this tab */
export const selectWallet = (walletId: string): void => pickWallet(walletId);

/** Web only: "Use a web wallet". Makes it (once; repeats get the same one) and works with it here */
export function useCreateWebWallet() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => fetchy.post<WalletList>("/wallets/web", {}),
    onSuccess: (list) => {
      if (list.selected_wallet_id) pickWallet(list.selected_wallet_id);
      queryClient.setQueryData(withWallet(queryKeys.wallets), list);
      clearWalletRequired();
      void queryClient.invalidateQueries({ queryKey: queryKeys.userMe });
    },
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

/**
 * The wallet this tab's money actions use, when the member has more than one
 * (else null: with one wallet there's nothing to tell apart). Send, Sell, Buy
 * and Receive name it (Buy's and Receive's "Sats go to" row).
 */
export function useMoneyWallet(): WalletView | null {
  const wallet = useSessionWallet();
  const several = useWalletList().length > 1;
  return several && wallet ? wallet : null;
}

/** "your web wallet" / "@main_account": a wallet in a sentence */
export const walletInText = (wallet: WalletView): string =>
  wallet.kind === "web" ? "your web wallet" : wallet.label;

/** On an approval: which wallet the money leaves from */
export const walletFromText = (wallet: WalletView): string =>
  wallet.kind === "web" ? "From your web wallet" : `From ${wallet.label}`;
