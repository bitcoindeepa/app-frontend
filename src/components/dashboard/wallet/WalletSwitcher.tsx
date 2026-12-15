"use client";

import { useState } from "react";
import { cn } from "cn";
import { Check } from "lucide-react";
import { Cell } from "@/components/ui/cell";
import { Sheet } from "@/components/ui/sheet";
import { TelegramAppIcon } from "@/components/ui/app-icons";
import { Emoji } from "@/components/ui/emoji";
import { selectWallet, useWallets, walletInText, type WalletView } from "@/hooks/query/useWallets";
import { haptic, usePlatform } from "@/platform";
import { ChipChevron } from "./TotalValueCard";

function WalletIcon({ kind }: { kind: WalletView["kind"] }) {
  return kind === "telegram" ? <TelegramAppIcon size={30} /> : <Emoji src="/emoji/wallet.webp" />;
}

/** Web only, and only with more than one wallet: the Mini App is always its own Telegram account's */
export function useWalletSwitcherShown(): boolean {
  const web = usePlatform().kind === "web";
  const { data } = useWallets();
  return web && !!data && data.wallets.length > 1;
}

/**
 * The chip at the top left of the balance card (in place of "Total value"):
 * which wallet this tab's wallet screen (and every money action) works with.
 * The card shows only that wallet's balance. Render it only when
 * useWalletSwitcherShown() says so. `onPage`: on the page background
 * (Activity) rather than on the balance card.
 */
export function WalletSwitcher({ onPage = false }: { onPage?: boolean }) {
  const { data } = useWallets();
  const [open, setOpen] = useState(false);
  if (!data) return null;

  const current = data.wallets.find((w) => w.id === data.selected_wallet_id);
  return (
    <>
      <button
        type="button"
        aria-label={`Wallet: ${current?.label ?? "choose one"}. Switch wallet`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          haptic.impact("light");
          setOpen(true);
        }}
        className={cn(
          "press hit inline-flex h-7 min-w-0 items-center gap-1 rounded-lg border-0 pr-1.5 pl-2.5 text-[13px] leading-4 font-bold",
          onPage ? "bg-card text-foreground shadow-card" : "bg-onbrand-tile text-onbrand-tile-ink"
        )}
      >
        <span className="truncate">{current?.label ?? "Choose a wallet"}</span>
        <ChipChevron />
      </button>
      <Sheet open={open} onOpenChange={setOpen} title="Your wallets">
        <ul className="flex flex-col gap-2 px-4 pb-2" aria-label="Your wallets">
          {data.wallets.map((w) => (
            <li key={w.id}>
              <Cell
                as="button"
                aria-pressed={w.id === data.selected_wallet_id}
                before={<WalletIcon kind={w.kind} />}
                after={
                  w.id === data.selected_wallet_id ? (
                    <Check className="text-success size-5" strokeWidth={3} aria-hidden />
                  ) : undefined
                }
                subtitle={w.kind === "telegram" ? "Telegram wallet" : "Made on the web"}
                onClick={() => {
                  if (w.id === data.selected_wallet_id) {
                    setOpen(false);
                    return;
                  }
                  haptic.impact("light");
                  // This tab only: other tabs keep their own wallet
                  selectWallet(w.id);
                  setOpen(false);
                }}
              >
                {w.label}
              </Cell>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}

/**
 * "Pays into @main_account" / "Pays into your web wallet": the wallet a plan pays into, for a
 * member with more than one wallet (null otherwise, or when the backend
 * doesn't say which).
 */
export function usePlanWalletNote(walletId: string | null | undefined): string | null {
  const { data } = useWallets();
  if (!walletId || !data || data.wallets.length < 2) return null;
  const wallet = data.wallets.find((w) => w.id === walletId);
  if (!wallet) return null;
  return `Pays into ${walletInText(wallet)}`;
}
