"use client";

import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Cell } from "@/components/ui/cell";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { TelegramAppIcon } from "@/components/ui/app-icons";
import { Emoji } from "@/components/ui/emoji";
import { useSelectWallet, useWallets, type WalletView } from "@/hooks/query/useWallets";
import { haptic, usePlatform } from "@/platform";

function WalletIcon({ kind }: { kind: WalletView["kind"] }) {
  return kind === "telegram" ? <TelegramAppIcon size={30} /> : <Emoji src="/emoji/wallet.webp" />;
}

/**
 * Web only, and only with more than one wallet: which wallet the wallet
 * screen (and every money action) works with. Shows only the selected
 * wallet's balance; the Mini App is always its own Telegram account's.
 */
export function WalletSwitcher() {
  const web = usePlatform().kind === "web";
  const { data } = useWallets();
  const select = useSelectWallet();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  if (!web || !data || data.wallets.length < 2) return null;

  const current = data.wallets.find((w) => w.id === data.selected_wallet_id);
  return (
    <>
      <button
        type="button"
        aria-label={`Wallet: ${current?.label ?? "choose one"}. Switch wallet`}
        onClick={() => {
          haptic.impact("light");
          setOpen(true);
        }}
        className="press bg-chip text-foreground flex h-9 items-center gap-1.5 self-start rounded-full border-0 px-3 text-[14px] font-semibold"
      >
        {current?.label ?? "Choose a wallet"}
        <ChevronDown className="size-4" strokeWidth={2.5} aria-hidden />
      </button>
      <Sheet open={open} onOpenChange={setOpen} title="Your wallets">
        <ul className="flex flex-col gap-2 px-4 pb-2" aria-label="Your wallets">
          {data.wallets.map((w) => (
            <li key={w.id}>
              <Cell
                as="button"
                aria-pressed={w.id === data.selected_wallet_id}
                disabled={select.isPending}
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
                  select.mutate(w.id, {
                    onSuccess: () => setOpen(false),
                    onError: (e) => {
                      haptic.notify("error");
                      toast({ type: "error", title: "Couldn't switch", description: e.message });
                    },
                  });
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
 * "on @main_account" / "on your web wallet": the wallet a plan pays into, for a
 * member with more than one wallet (null otherwise, or when the backend
 * doesn't say which).
 */
export function usePlanWalletNote(walletId: string | null | undefined): string | null {
  const { data } = useWallets();
  if (!walletId || !data || data.wallets.length < 2) return null;
  const wallet = data.wallets.find((w) => w.id === walletId);
  if (!wallet) return null;
  return wallet.kind === "web" ? "on your web wallet" : `on ${wallet.label}`;
}
