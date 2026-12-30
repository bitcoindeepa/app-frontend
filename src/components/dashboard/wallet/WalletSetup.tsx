"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { TelegramAppIcon } from "@/components/ui/app-icons";
import { useTelegramLinkStartParam } from "@/hooks/query/useUserMe";
import { useCreateWebWallet, useWalletSetupNeeded } from "@/hooks/query/useWallets";
import { miniAppUrl } from "@/lib/constants";
import { openMiniApp } from "@/lib/open-mini-app";
import { queryKeys } from "@/lib/query-keys";
import {
  getServerWalletRequiredAt,
  getWalletRequiredAt,
  subscribeWalletSetup,
} from "@/lib/wallet-setup";
import { haptic, usePlatform } from "@/platform";

export const WALLET_SETUP_TEXT = "Link your Telegram wallet, or use a web wallet instead.";

/**
 * Link Telegram (the Mini App, with the same one-time ticket as the wallet's
 * "Link your Telegram wallet" step) or Use a web wallet (`POST /wallets/web`).
 * Coming back to this tab after linking reads `/user/me` again.
 */
function WalletSetupActions({ onDone }: { onDone?: () => void }) {
  const platform = usePlatform();
  const queryClient = useQueryClient();
  const toast = useToast();
  const createWeb = useCreateWebWallet();
  const linkTicket = useTelegramLinkStartParam(true);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.userMe });
      void queryClient.invalidateQueries({ queryKey: queryKeys.wallets });
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [queryClient]);

  return (
    <div className="flex flex-col gap-2">
      <a
        href={miniAppUrl(linkTicket.startParam)}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonVariants()}
        onClick={(e) => {
          haptic.impact("medium");
          openMiniApp(e, platform.isMobileDevice, linkTicket.startParam);
          linkTicket.used();
        }}
      >
        <TelegramAppIcon size={22} />
        Link Telegram
      </a>
      <Button
        variant="secondary"
        loading={createWeb.isPending}
        onClick={() => {
          haptic.impact("light");
          createWeb.mutate(undefined, {
            onSuccess: () => {
              haptic.notify("success");
              toast({ type: "success", title: "Your web wallet is ready" });
              onDone?.();
            },
            onError: (e) => {
              haptic.notify("error");
              toast({ type: "error", title: "Couldn't make your wallet", description: e.message });
            },
          });
        }}
      >
        Use a web wallet
      </Button>
    </div>
  );
}

/** On the wallet: shown until they choose (web, no wallet yet) */
export function WalletSetupCard() {
  if (!useWalletSetupNeeded()) return null;
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-[17px] leading-5 font-semibold">Set up your wallet</h2>
        <p className="text-ink2 text-[14px] leading-5">{WALLET_SETUP_TEXT}</p>
      </div>
      <WalletSetupActions />
    </Card>
  );
}

/**
 * Over any screen: a money action answered 409 wallet_required. Closing it
 * keeps the wallet's card; the next 409 opens it again.
 */
export function WalletSetupSheet() {
  const needed = useWalletSetupNeeded();
  const requiredAt = useSyncExternalStore(
    subscribeWalletSetup,
    getWalletRequiredAt,
    getServerWalletRequiredAt
  );
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const open = needed && requiredAt !== null && closedAt !== requiredAt;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setClosedAt(requiredAt);
      }}
      title="Set up your wallet"
      footer={<WalletSetupActions onDone={() => setClosedAt(requiredAt)} />}
    >
      <div className="flex flex-col items-center gap-2 px-6 pt-1 pb-2 text-center">
        <h2 className="mt-1 text-[20px] leading-6">Choose your wallet first</h2>
        <p className="text-ink2 text-[14px] leading-5">{WALLET_SETUP_TEXT}</p>
      </div>
    </Sheet>
  );
}
