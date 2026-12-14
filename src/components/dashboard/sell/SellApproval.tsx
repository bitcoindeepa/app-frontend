"use client";

import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ReloginPrompt } from "@/components/auth/ReloginPrompt";
import { useCancelSell, usePaySell, type SellOrder } from "@/hooks/query/useSell";
import { useSecondsLeft } from "@/hooks/useSecondsLeft";
import { useWalletList, walletFromText } from "@/hooks/query/useWallets";
import { TELEGRAM_BOT_URL } from "@/lib/constants";
import { PasskeyStepError } from "@/lib/passkey";
import { FetchyError } from "@/lib/fetchy";
import { fmtSatsUnit } from "@/lib/formatters";
import { isReloginError } from "@/lib/p2p";
import { haptic, usePlatform } from "@/platform";

/** Title and text for a sale waiting on its payment, by the payment's state. */
export function collectView(order: SellOrder): { title: string; text: string; waiting: boolean } {
  switch (order.collect?.state) {
    case "pending":
      return {
        title: "Approve the payment",
        text: order.collect.payInApp
          ? `Pay ${fmtSatsUnit(order.sats)} from your wallet to finish this sale. You can also tap ✅ Pay in the bot chat.`
          : `Tap ✅ Pay in the Bitcoin Deepa bot chat to send ${fmtSatsUnit(order.sats)} and finish this sale.`,
        waiting: true,
      };
    case "awaiting_confirmation":
      return {
        title: "Confirm in the bot chat",
        text: "This payment is above your daily allowance. Tap Confirm in the Bitcoin Deepa bot chat to finish the sale.",
        waiting: true,
      };
    case "requesting":
      return {
        title: "Starting your sale",
        text: "Setting up the payment. This only takes a moment.",
        waiting: false,
      };
    default:
      return {
        title: "Selling your sats",
        text: "Taking the sats from your wallet. This only takes a moment.",
        waiting: false,
      };
  }
}

/** Asks, then cancels a sale that isn't paid yet (also on the CeyPass gate) */
export function useCancelSale(id: string) {
  const platform = usePlatform();
  const toast = useToast();
  const mutation = useCancelSell(id);
  const cancel = async () => {
    const ok = await platform.confirm({
      title: "Cancel sale",
      message: "Cancel this sale? Nothing will be sold.",
      confirmText: "Cancel sale",
    });
    if (!ok) return;
    try {
      await mutation.mutateAsync();
    } catch (err) {
      toast({
        type: "error",
        title: "Couldn't cancel",
        description: err instanceof Error ? err.message : "Try again.",
      });
    }
  };
  return { cancel, mutation };
}

const fmtCountdown = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * The actions of a sale waiting for the user: pay in the app (when the
 * backend allows it), open the bot chat, or cancel before paying.
 */
export function SellApproval({ order }: { order: SellOrder }) {
  const platform = usePlatform();
  const toast = useToast();
  const pay = usePaySell(order.id, order.walletId);
  // Several wallets: say which one pays (the sale's own)
  const wallets = useWalletList();
  const from = wallets.length > 1 ? wallets.find((w) => w.id === order.walletId) : undefined;
  const { cancel: onCancel, mutation: cancel } = useCancelSale(order.id);
  const [prompt, setPrompt] = useState(false);
  const collect = order.collect;
  const secondsLeft = useSecondsLeft(collect?.expiresAt);

  const onPay = useCallback(async () => {
    haptic.impact("medium");
    try {
      await pay.mutateAsync();
      haptic.notify("success");
    } catch (err) {
      // The passkey step didn't finish: nothing was paid
      if (err instanceof PasskeyStepError) {
        if (!err.cancelled) haptic.notify("error");
        toast({
          type: err.cancelled ? undefined : "error",
          title: err.cancelled ? "Not paid" : "Payment not approved",
          description: err.message,
        });
        return;
      }
      if (err instanceof FetchyError && isReloginError(err.code)) {
        setPrompt(true);
        return;
      }
      if (!(err instanceof FetchyError) || err.status >= 500) {
        // It may have gone through: the order keeps being checked
        toast({
          title: "Checking your payment",
          description: "We didn't get an answer in time. Checking whether it went through.",
        });
        return;
      }
      haptic.notify("error");
      toast({ type: "error", title: "Payment failed", description: err.message });
    }
  }, [pay, toast, setPrompt]);

  if (!collect) return null;
  const pending = collect.state === "pending";
  const inBot = pending || collect.state === "awaiting_confirmation";
  if (!inBot) return null;
  const payHere = pending && collect.payInApp;

  return (
    <div className="flex flex-col gap-2">
      {pending && secondsLeft > 0 && (
        <p
          aria-live="polite"
          className="bg-chip text-ink2 num rounded-xl px-3.5 py-3 text-center text-[13px] font-semibold"
        >
          {fmtCountdown(secondsLeft)} left to approve. After that the sale is cancelled and nothing
          is sold.
        </p>
      )}
      {payHere && from && (
        <p className="text-ink2 text-center text-[13px] font-semibold">{walletFromText(from)}</p>
      )}
      {payHere && (
        <Button
          loading={pay.isPending}
          disabled={pay.isPending || cancel.isPending || secondsLeft === 0}
          onClick={() => void onPay()}
        >
          Pay {fmtSatsUnit(order.sats)}
        </Button>
      )}
      <Button
        variant={payHere ? "secondary" : "default"}
        onClick={() => platform.openTelegramLink(TELEGRAM_BOT_URL)}
      >
        Open the bot chat
      </Button>
      {pending && (
        <Button
          variant="text"
          size="text"
          className="text-loss w-full"
          loading={cancel.isPending}
          disabled={pay.isPending || cancel.isPending}
          onClick={() => void onCancel()}
        >
          Cancel sale
        </Button>
      )}
      <ReloginPrompt open={prompt} onOpenChange={setPrompt} action="pay" />
    </div>
  );
}
