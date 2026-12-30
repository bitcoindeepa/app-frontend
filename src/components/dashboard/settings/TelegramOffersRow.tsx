"use client";

import { Button } from "@/components/ui/button";
import { TelegramAppIcon } from "@/components/ui/app-icons";
import { ListRow } from "@/components/ui/section";
import {
  offerLabel,
  useAddTelegramOffer,
  useDismissedTelegramOffers,
} from "@/hooks/query/useTelegramOffers";
import { OpenTelegramLink } from "@/components/dashboard/wallet/OpenTelegramLink";
import { haptic } from "@/platform";

/**
 * Web only: a Telegram account on their CeyPass that they said "Not now" to
 * on the wallet (remembered in this browser only). Here they can still add
 * it (or open Telegram, for one the web can't add); once added it's no longer
 * offered and the row goes away.
 */
export function TelegramOffersRows() {
  const offers = useDismissedTelegramOffers();
  const add = useAddTelegramOffer();
  return offers.map((offer) => {
    const label = offerLabel(offer);
    const busy = add.isPending && add.variables?.telegram_id === offer.telegram_id;
    return (
      <ListRow
        key={offer.telegram_id}
        icon={<TelegramAppIcon size={26} />}
        title={offer.username ? label : "Telegram account"}
        subtitle={
          offer.inTelegram
            ? "Open Telegram to add this wallet"
            : "On your CeyPass. Add it as a wallet"
        }
        after={
          offer.inTelegram ? (
            <OpenTelegramLink offer={offer} size="sm" />
          ) : (
            <Button
              size="sm"
              loading={busy}
              disabled={add.isPending}
              aria-label={`Add ${label} as a wallet`}
              onClick={() => {
                haptic.impact("light");
                // Toasts: useAddTelegramOffer (this row is gone once it's added)
                add.mutate(offer);
              }}
            >
              Add
            </Button>
          )
        }
      />
    );
  });
}
