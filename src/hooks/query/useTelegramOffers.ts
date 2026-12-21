"use client";

import { useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import { isWalletQuery } from "@/hooks/query/useWallets";
import fetchy, { FetchyError } from "@/lib/fetchy";
import { useToast } from "@/components/ui/toast";
import { haptic, usePlatform } from "@/platform";
import { queryKeys } from "@/lib/query-keys";
import {
  getDismissedOffers,
  getServerDismissedOffers,
  subscribeDismissedOffers,
} from "@/lib/telegram-offer-dismissals";

/** A Telegram account their CeyPass shares that could become one of their wallets */
export interface TelegramOffer {
  telegram_id: string;
  /** Without the @; null when the account has none */
  username: string | null;
}

/**
 * Web only: GET /wallets/telegram-offers (worked out live from CeyPass by
 * the backend), split by whether this browser said "Not now" to them.
 */
function useOffersByDismissal(): { open: TelegramOffer[]; dismissed: TelegramOffer[] } {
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
  const offers = data?.offers ?? [];
  return {
    open: offers.filter((offer) => !dismissed.includes(offer.telegram_id)),
    dismissed: offers.filter((offer) => dismissed.includes(offer.telegram_id)),
  };
}

/** The wallet's offer cards: less the ones this browser said "Not now" to */
export function useTelegramOffers(): TelegramOffer[] {
  return useOffersByDismissal().open;
}

/** Settings: the ones this browser said "Not now" to, still on their CeyPass */
export function useDismissedTelegramOffers(): TelegramOffer[] {
  return useOffersByDismissal().dismissed;
}

/** Why an Add was refused (`offer_not_found`): the backend's words suggest a retry that won't help */
export const OFFER_GONE_MESSAGE = "It may have been removed from your CeyPass, or added already.";

/**
 * "Add": it becomes one of their wallets; everything about wallets is read
 * again. The toasts are here, not in `mutate`'s callbacks: reading the offers
 * again unmounts the card (the account is no longer offered), and callbacks
 * passed to `mutate` don't run once their component is gone.
 */
export function useAddTelegramOffer() {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (offer: TelegramOffer) =>
      fetchy.post<{ added: true }>(`/wallets/telegram-offers/${offer.telegram_id}/add`, {}),
    onSuccess: (_data, offer) => {
      haptic.notify("success");
      toast({ type: "success", title: capitalized(`${offerLabel(offer)} added`) });
    },
    onError: (e, offer) => {
      // The lock screen is up: they unlock, then tap Add again
      if (e instanceof FetchyError && e.code === "passkey_required") return;
      haptic.notify("error");
      toast({
        type: "error",
        title: `Couldn't add ${offerLabel(offer)}`,
        description:
          e instanceof FetchyError && e.code === "offer_not_found" ? OFFER_GONE_MESSAGE : e.message,
      });
    },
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

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
