"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { OpenTelegramLink } from "@/components/dashboard/wallet/OpenTelegramLink";
import { TelegramAppIcon } from "@/components/ui/app-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { List, ListRow } from "@/components/ui/section";
import { Sheet } from "@/components/ui/sheet";
import {
  offerLabel,
  useAddTelegramOffer,
  useAllTelegramOffers,
} from "@/hooks/query/useTelegramOffers";
import { useWalletList } from "@/hooks/query/useWallets";
import { haptic, usePlatform } from "@/platform";
import { TelegramLinkRow } from "./TelegramLinkRow";

/**
 * Web only: everything about Telegram in one row. It opens a sheet with their
 * Telegram wallets, the accounts on their CeyPass still to add (the badge
 * counts them, "Not now" ones too) and Link while they have no Telegram. With
 * nothing to list it's just the Link row.
 */
export function TelegramRow() {
  const web = usePlatform().kind === "web";
  const wallets = useWalletList().filter((w) => w.kind === "telegram");
  const offers = useAllTelegramOffers();
  const add = useAddTelegramOffer();
  const [open, setOpen] = useState(false);

  if (!web) return null;
  // While open it stays: an added offer can go before the wallets are read again
  if (!open && wallets.length === 0 && offers.length === 0) return <TelegramLinkRow />;

  return (
    <>
      <ListRow
        icon={<TelegramAppIcon size={26} />}
        title="Telegram"
        subtitle={wallets.map((w) => w.label).join(", ") || "Add your Telegram wallet"}
        aria-haspopup="dialog"
        onClick={() => {
          haptic.impact("light");
          setOpen(true);
        }}
        after={
          <span className="flex shrink-0 items-center gap-1.5">
            {offers.length > 0 && <Badge variant="pending">{offers.length} to add</Badge>}
            <ChevronRight className="text-ink3 size-5" aria-hidden />
          </span>
        }
      />
      <Sheet open={open} onOpenChange={setOpen} title="Telegram">
        <List className="mx-4 mb-2">
          {wallets.map((w) => (
            <ListRow
              key={w.id}
              icon={<TelegramAppIcon size={26} />}
              title={w.label}
              subtitle="Telegram wallet"
              after={<Badge variant="active">Added</Badge>}
            />
          ))}
          {offers.map((offer) => (
            <ListRow
              key={offer.telegram_id}
              icon={<TelegramAppIcon size={26} />}
              title={offer.username ? offerLabel(offer) : "Telegram account"}
              subtitle={offer.inTelegram ? "Open Telegram to add this wallet" : "On your CeyPass"}
              after={
                offer.inTelegram ? (
                  <OpenTelegramLink offer={offer} size="sm" />
                ) : (
                  <Button
                    size="sm"
                    loading={add.isPending && add.variables?.telegram_id === offer.telegram_id}
                    disabled={add.isPending}
                    aria-label={`Add ${offerLabel(offer)} as a wallet`}
                    onClick={() => {
                      haptic.impact("light");
                      // Toasts: useAddTelegramOffer
                      add.mutate(offer);
                    }}
                  >
                    Add
                  </Button>
                )
              }
            />
          ))}
          <TelegramLinkRow />
        </List>
      </Sheet>
    </>
  );
}
