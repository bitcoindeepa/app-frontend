"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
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
  wallets: (WalletView & { selected: boolean })[];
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
 * Everything on screen belongs to the wallet the session works with
 * (balance, history, plan, P2P, sales): after a switch, read it all again.
 */
function walletChanged(queryClient: QueryClient, list: WalletList) {
  queryClient.setQueryData(queryKeys.wallets, list);
  clearWalletRequired();
  void queryClient.invalidateQueries({
    predicate: (q) => q.queryKey[0] !== queryKeys.wallets[0],
  });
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
