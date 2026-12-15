"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TelegramAppIcon } from "@/components/ui/app-icons";
import { useToast } from "@/components/ui/toast";
import {
  offerLabel,
  useAddTelegramOffer,
  useTelegramOffers,
  type TelegramOffer,
} from "@/hooks/query/useTelegramOffers";
import { FetchyError } from "@/lib/fetchy";
import { dismissOffer } from "@/lib/telegram-offer-dismissals";
import { haptic } from "@/platform";

/**
 * Web: "We found @name in your CeyPass. Add it to Bitcoin Deepa as a
 * wallet?" One card per Telegram account their CeyPass shares that could
 * become a wallet. Nothing is added until they tap Add; "Not now" hides it in
 * this browser.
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
  const toast = useToast();
  const label = offerLabel(offer);
  const busy = add.isPending && add.variables === offer.telegram_id;

  return (
    <Card className="flex flex-col gap-3 p-4" role="region" aria-label={`Add ${label}`}>
      <div className="flex items-start gap-3">
        <TelegramAppIcon size={36} />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="truncate text-[17px] leading-5 font-semibold">Add {label} as a wallet?</h2>
          <p className="text-ink2 text-[14px] leading-5">
            We found {label} in your CeyPass. Add it to Bitcoin Deepa to use its wallet here too.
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
        <Button
          loading={busy}
          onClick={() => {
            haptic.impact("light");
            add.mutate(offer.telegram_id, {
              onSuccess: () => {
                haptic.notify("success");
                toast({ type: "success", title: `${label} added` });
              },
              onError: (e) => {
                // The lock screen is up: they unlock, then tap Add again
                if (e instanceof FetchyError && e.code === "passkey_required") return;
                haptic.notify("error");
                toast({ type: "error", title: `Couldn't add ${label}`, description: e.message });
              },
            });
          }}
        >
          Add
        </Button>
      </div>
    </Card>
  );
}
