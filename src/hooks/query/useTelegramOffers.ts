"use client";

import { useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import { isWalletQuery } from "@/hooks/query/useWallets";
import fetchy from "@/lib/fetchy";
import { queryKeys } from "@/lib/query-keys";
import {
  getDismissedOffers,
  getServerDismissedOffers,
  subscribeDismissedOffers,
} from "@/lib/telegram-offer-dismissals";
import { usePlatform } from "@/platform";

/** A Telegram account their CeyPass shares that could become one of their wallets */
export interface TelegramOffer {
  telegram_id: string;
  /** Without the @; null when the account has none */
  username: string | null;
}

/**
 * Web only: GET /wallets/telegram-offers (worked out live from CeyPass by
 * the backend), less the ones this browser said "Not now" to.
 */
export function useTelegramOffers(): TelegramOffer[] {
  const web = usePlatform().kind === "web";
  const isAuthed = useSession().status === "authenticated";
  const dismissed = useSyncExternalStore(
    subscribeDismissedOffers,
    getDismissedOffers,
    getServerDismissedOffers
  );
  const { data } = useQuery({
    queryKey: queryKeys.telegramOffers,
    queryFn: () => fetchy.get<{ offers: TelegramOffer[] }>("/wallets/telegram-offers"),
    enabled: web && isAuthed,
    // Not worth an error anywhere: no card
    retry: false,
  });
  return (data?.offers ?? []).filter((offer) => !dismissed.includes(offer.telegram_id));
}

/** "Add": it becomes one of their wallets; everything about wallets is read again */
export function useAddTelegramOffer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (telegramId: string) =>
      fetchy.post<{ added: true }>(`/wallets/telegram-offers/${telegramId}/add`, {}),
    onSettled: () =>
      queryClient.invalidateQueries({
        predicate: (q) =>
          isWalletQuery(q.queryKey) ||
          q.queryKey[0] === queryKeys.userMe[0] ||
          q.queryKey[0] === queryKeys.wallets[0] ||
          q.queryKey[0] === queryKeys.telegramOffers[0],
      }),
  });
}

/** "@name", or "a Telegram account" when it has no username */
export const offerLabel = (offer: TelegramOffer): string =>
  offer.username ? `@${offer.username}` : "a Telegram account";
