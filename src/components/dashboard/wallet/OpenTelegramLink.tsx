"use client";

import { buttonVariants } from "@/components/ui/button";
import { offerLabel, type TelegramOffer } from "@/hooks/query/useTelegramOffers";
import { TELEGRAM_MINI_APP_URL } from "@/lib/constants";
import { openMiniApp } from "@/lib/open-mini-app";
import { haptic, usePlatform } from "@/platform";

/** Opens the Mini App: launching it from that Telegram account adds its wallet */
export function OpenTelegramLink({ offer, size }: { offer: TelegramOffer; size?: "sm" }) {
  const { isMobileDevice } = usePlatform();
  return (
    <a
      href={TELEGRAM_MINI_APP_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open Telegram to add ${offerLabel(offer)}`}
      className={buttonVariants({ size })}
      onClick={(e) => {
        haptic.impact("light");
        openMiniApp(e, isMobileDevice);
      }}
    >
      {size === "sm" ? "Open" : "Open Telegram"}
    </a>
  );
}
