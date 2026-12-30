"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TelegramAppIcon } from "@/components/ui/app-icons";
import {
  offerLabel,
  useAddTelegramOffer,
  useTelegramOffers,
  type TelegramOffer,
} from "@/hooks/query/useTelegramOffers";
import { dismissOffer } from "@/lib/telegram-offer-dismissals";
import { haptic } from "@/platform";
import { OpenTelegramLink } from "./OpenTelegramLink";

/**
 * Web: "We found @name in your CeyPass. Add it to Bitcoin Deepa as a
 * wallet?" One card per Telegram account their CeyPass shares that could
 * become a wallet. Nothing is added until they tap Add; "Not now" hides it in
 * this browser. One that can't be added from the web gets "Open Telegram".
 */
export function TelegramOfferCards() {
  const offers = useTelegramOffers();
  if (offers.length === 0) return null;
  return (
    <>
      {offers.map((offer) => (
        <TelegramOfferCard key={offer.telegram_id} offer={offer} />
      ))}
    </>
  );
}

function TelegramOfferCard({ offer }: { offer: TelegramOffer }) {
  const add = useAddTelegramOffer();
  const label = offerLabel(offer);
  const busy = add.isPending && add.variables?.telegram_id === offer.telegram_id;

  return (
    <Card className="flex flex-col gap-3 p-4" role="region" aria-label={`Add ${label}`}>
      <div className="flex items-start gap-3">
        <TelegramAppIcon size={36} />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-[17px] leading-5 font-semibold [overflow-wrap:anywhere]">
            Add {label} as a wallet?
          </h2>
          <p className="text-ink2 text-[14px] leading-5">
            {offer.inTelegram
              ? `This one can only be added from Telegram. Open Bitcoin Deepa there as ${offer.username ? label : "that account"} to add it.`
              : `We found ${label} in your CeyPass. Add it to Bitcoin Deepa to use its wallet here too.`}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            haptic.select();
            dismissOffer(offer.telegram_id);
          }}
        >
          Not now
        </Button>
        {offer.inTelegram ? (
          <OpenTelegramLink offer={offer} />
        ) : (
          <Button
            loading={busy}
            onClick={() => {
              haptic.impact("light");
              // Toasts: useAddTelegramOffer (this card is gone once it's added)
              add.mutate(offer);
            }}
          >
            Add
          </Button>
        )}
      </div>
    </Card>
  );
}
