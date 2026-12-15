"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { KeyValueList } from "@/components/ui/section";
import { useToast } from "@/components/ui/toast";
import { useSheets } from "@/components/dashboard/sheets";
import { bankRequiredCopy } from "@/components/dashboard/sell/bank-required";
import {
  isSellInProgress,
  SellOrderPending,
  SellOrderStatus,
} from "@/components/dashboard/sell/SellOrderStatus";
import { useBankAccounts } from "@/hooks/query/useBankAccounts";
import {
  useConfirmSell,
  useSellOrder,
  useSellPrice,
  useSellQuote,
  type SellOrder,
} from "@/hooks/query/useSell";
import { useWalletMetrics } from "@/hooks/query/useWalletMetrics";
import { useP2pMe } from "@/hooks/query/useP2p";
import { useWalletAtOpen, useWalletLoading } from "@/hooks/query/useWallets";
import { FetchyError } from "@/lib/fetchy";
import { fmtLkrCurrency, fmtLkrExact, fmtSatsUnit } from "@/lib/formatters";
import { estimateSellLkr, satsForLkr } from "@/lib/sell";
import { sellAmountSchema } from "@/lib/validations";
import { haptic } from "@/platform";
import type { FlowArgs, FlowStep, FlowView } from "./flow";
import {
  DualAmount,
  DualHint,
  GateNotice,
  Presets,
  PriceFooter,
  useDualAmount,
} from "./DualAmount";
import { ErrorRow, HoldButton, LockRow, ReviewHeader } from "./parts";
import { fmtFeePercent } from "./useBuyFlow";
import { verifyCopy } from "./verify-copy";
import { MovableHint } from "./MovableBalance";

function useSecondsLeft(expiresAt: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);
  if (!expiresAt) return 0;
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
}

/**
 * Sell: amount (type sats or rupees) → review with the real quote and its
 * expiry → press and hold to confirm → the order's status, polled until it's
 * done. Missing KYC or a verified bank shows as a notice on the amount screen.
 */
export function useSellFlow({ kyc, close, open }: FlowArgs): FlowView {
  const router = useRouter();
  const toast = useToast();
  const { openAddBank } = useSheets();
  const [step, setStep] = useState<FlowStep>("amount");
  const [dir, setDir] = useState<"fwd" | "back">("fwd");
  const [quote, setQuote] = useState<SellOrder | null>(null);
  // How long the quote was held for when it arrived (drives the ring)
  const [lockSeconds, setLockSeconds] = useState(60);
  const [forceExpired, setForceExpired] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);

  // Sats in savings pots can't be collected, so sell up to the spendable
  // balance. /p2p/me is live (the bot's spendable balance and pots, from one
  // read); the wallet summary can be a few seconds older. Fall back to the
  // summary when /p2p/me isn't available (P2P off, an old login): its numbers
  // are older but agree with each other.
  const me = useP2pMe(open);
  const { refetch: refetchMe } = me;
  // Read it again on every open: a sale or send paid moments ago (in the bot
  // chat too) may not have reached the cached value yet
  useEffect(() => {
    if (open) void refetchMe();
  }, [open, refetchMe]);
  const summary = useWalletMetrics();
  // Only the latest /p2p/me answer counts: after a failed refetch TanStack
  // keeps the old data, which can be older than the summary
  const live = me.isSuccess ? me.data : undefined;
  const spendableSats = live ? live.balance : summary.spendableSats;
  const potSats = live ? (live.pot_balance ?? 0) : summary.potSats;
  const balanceAvailable = live ? true : summary.balanceAvailable;
  const balanceLoading = me.isLoading || (!live && summary.isLoading);
  const { data: price } = useSellPrice(open);
  const { current: bankAccount, verified, isLoading: bankLoading } = useBankAccounts();
  // The wallet the sats leave from: the one shown when the sheet opened
  const shownWallet = useWalletAtOpen(open);
  const walletLoading = useWalletLoading(shownWallet);
  const quoteM = useSellQuote(shownWallet?.id);
  const confirm = useConfirmSell();
  const { data: order } = useSellOrder(orderId ?? "");
  const secondsLeft = useSecondsLeft(quote?.expiresAt);

  const d = useDualAmount({
    initial: "sats",
    toSats: (lkr) =>
      price ? satsForLkr(lkr, price.feeBasisPoints, price.btcLkrRate, price.bankChargeLkr ?? 0) : 0,
    toLkr: (sats) =>
      price
        ? estimateSellLkr(sats, price.feeBasisPoints, price.btcLkrRate, price.bankChargeLkr ?? 0)
            .amountLkr
        : 0,
  });
  const sats = d.sats;
  // The balance may still be loading: don't judge the amount against 0
  const parsed =
    d.hasValue && !balanceLoading
      ? sellAmountSchema(spendableSats, price?.minSats, price?.maxSats, potSats).safeParse(sats)
      : null;
  const error = parsed && !parsed.success ? parsed.error.issues[0]?.message : undefined;
  const amountOk = !!parsed?.success && balanceAvailable;
  const maxSats = Math.min(spendableSats, price?.maxSats ?? spendableSats);

  const ready = kyc.approved && !!verified;
  // The review needs a quote, KYC and a verified bank (any can change while it's open).
  const current: FlowStep = step === "review" && quote && ready ? "review" : "amount";
  const bankLabel = verified ? `${verified.bankName} ${verified.accountNumber}` : "your bank";
  const busy = confirm.isPending;

  const go = (to: FlowStep, d: "fwd" | "back") => {
    setDir(d);
    setStep(to);
  };

  const getQuote = (forSats: number, then?: () => void) => {
    quoteM.mutate(forSats, {
      onSuccess: (q) => {
        setQuote(q);
        setForceExpired(false);
        setLockSeconds(
          Math.max(1, Math.round((new Date(q.expiresAt).getTime() - Date.now()) / 1000))
        );
        then?.();
      },
      onError: () => haptic.notify("error"),
    });
  };

  const onContinue = () => {
    if (!amountOk || !ready || !parsed?.success) return;
    haptic.impact("light");
    getQuote(parsed.data, () => go("review", "fwd"));
  };

  const onSell = async () => {
    if (!quote) return;
    haptic.impact("heavy");
    try {
      const confirmed = await confirm.mutateAsync(quote.id);
      haptic.notify("success");
      setOrderId(confirmed.id);
    } catch (err) {
      // No answer (network error, timeout) or a server error: the sale may
      // have gone through. The status screen checks and shows what happened.
      if (!(err instanceof FetchyError) || err.status >= 500) {
        toast({
          title: "Checking your sale",
          description: "We didn't get an answer in time. Checking whether it went through.",
        });
        setOrderId(quote.id);
        return;
      }
      haptic.notify("error");
      if (err.status === 410) {
        setForceExpired(true);
        toast({ type: "error", title: "Quote expired", description: "Refresh to get a new rate." });
        return;
      }
      toast({ type: "error", title: "Sale failed", description: err.message });
    }
  };

  // ── Status (after confirm) ─────────────────────────────────────────────
  if (orderId) {
    const inProgress = isSellInProgress(order?.status);
    return {
      title: order?.status === "COMPLETED" ? "Sold" : inProgress ? "Selling" : "Sale",
      showKindToggle: false,
      stepKey: "status",
      dir: "fwd",
      body: order ? (
        <SellOrderStatus order={order} bankLabel={bankLabel} celebrateOnArrival />
      ) : (
        <SellOrderPending bankLabel={bankLabel} />
      ),
      footer: (
        <div className="flex flex-col gap-1">
          <Button variant={inProgress ? "secondary" : "default"} onClick={close}>
            {inProgress ? "Close" : "Done"}
          </Button>
          <Button
            variant="text"
            size="text"
            className="w-full"
            onClick={() => {
              close();
              router.push(`/dashboard/sell/${orderId}`);
            }}
          >
            {inProgress ? "We'll keep going. Track this sale" : "View sale"}
          </Button>
        </div>
      ),
      busy: false,
    };
  }

  let title = "Sell bitcoin";
  let body: React.ReactNode;
  let footer: React.ReactNode;

  if (current === "amount") {
    let hint: React.ReactNode;
    if (error) hint = error;
    else if (balanceLoading) hint = "Checking your balance…";
    else if (!balanceAvailable) hint = "Your balance couldn't be loaded right now";
    else hint = <MovableHint movableSats={spendableSats} />;

    const kycGate = !kyc.loading && !kyc.approved ? verifyCopy(kyc.status) : null;
    const bankGate = !kycGate && !bankLoading && !verified ? bankRequiredCopy(bankAccount) : null;

    body = (
      <div className="pt-3">
        {kycGate && (
          <GateNotice
            title={kycGate.title}
            text={kycGate.text}
            action={
              kycGate.cta
                ? {
                    label: kycGate.cta,
                    onClick: () => {
                      close();
                      router.push("/verification");
                    },
                  }
                : undefined
            }
          />
        )}
        {bankGate && (
          <GateNotice
            title={bankGate.title}
            text={bankGate.short}
            action={
              bankGate.inReview
                ? undefined
                : {
                    label: "Add bank",
                    onClick: () => {
                      haptic.impact("medium");
                      close();
                      // Let this sheet slide away before the bank form comes up
                      window.setTimeout(openAddBank, 260);
                    },
                  }
            }
          />
        )}
        {!kycGate && !bankGate && verified?.fellBack && (
          <GateNotice
            title="Payout account changed"
            text={`The account you chose is no longer available on CeyPass, so this sale pays ${bankLabel}.`}
          />
        )}
        <DualAmount
          id="sell"
          onSubmit={onContinue}
          d={d}
          top={{ unit: "sats", label: "You sell" }}
          bottom={{ unit: "lkr", label: "You receive" }}
          invalid={!!error}
        />
        <DualHint invalid={!!error || (!balanceLoading && !balanceAvailable)}>{hint}</DualHint>
        <Presets
          items={[25, 50, 75, 100].map((pc) => {
            const v = pc === 100 ? maxSats : Math.floor((spendableSats * pc) / 100);
            return {
              label: pc === 100 ? (maxSats < spendableSats ? "Max" : "All") : `${pc}%`,
              on: d.active === "sats" && v > 0 && sats === v,
              disabled: balanceLoading || v <= 0,
              pick: () => d.set("sats", v > 0 ? v : ""),
            };
          })}
        />
        {quoteM.error instanceof Error && (
          <div className="pt-2">
            <ErrorRow>{quoteM.error.message}</ErrorRow>
          </div>
        )}
        {price && (
          <PriceFooter>
            1 BTC ≈ {fmtLkrCurrency(price.btcLkrRate)} · {fmtFeePercent(price.feeBasisPoints)} fee
            {price.bankChargeLkr ? ` + ${fmtLkrExact(price.bankChargeLkr)} bank charge` : ""}
          </PriceFooter>
        )}
      </div>
    );
    footer = (
      <Button
        disabled={!amountOk || !ready || walletLoading}
        loading={quoteM.isPending || ((kyc.loading || bankLoading || walletLoading) && amountOk)}
        onClick={onContinue}
      >
        Review
      </Button>
    );
  } else if (quote) {
    title = "Review sale";
    const expired = forceExpired || secondsLeft === 0;
    body = (
      <>
        <ReviewHeader
          caption="You receive"
          big={fmtLkrExact(quote.amountLkr)}
          small={`for ${fmtSatsUnit(quote.sats)}`}
        />
        <LockRow
          secondsLeft={secondsLeft}
          totalSeconds={lockSeconds}
          expired={expired}
          refreshing={quoteM.isPending}
          onRefresh={() => getQuote(quote.sats)}
        />
        {quoteM.error instanceof Error && <ErrorRow>{quoteM.error.message}</ErrorRow>}
        <KeyValueList
          rows={[
            { k: "You sell", v: fmtSatsUnit(quote.sats) },
            { k: "Value", v: fmtLkrExact(quote.grossLkr) },
            {
              k: `Fee (${fmtFeePercent(quote.feeBasisPoints)})`,
              v: `− ${fmtLkrExact(quote.feeLkr)}`,
            },
            ...(quote.bankChargeLkr > 0
              ? [{ k: "Bank charge", v: `− ${fmtLkrExact(quote.bankChargeLkr)}` }]
              : []),
            { k: "Rate", v: `${fmtLkrExact(quote.btcLkrRate)} / BTC` },
            { k: "Paid to", v: bankLabel },
          ]}
        />
      </>
    );
    footer = (
      <>
        <HoldButton
          label="Press and Hold to Sell"
          disabled={expired || quoteM.isPending}
          loading={confirm.isPending}
          onConfirm={() => void onSell()}
        />
        <p className="text-ink3 mt-2 text-center text-[12px] font-semibold">
          {expired
            ? "Refresh the rate to sell"
            : "Press and hold to confirm. You'll approve the payment from your wallet next."}
        </p>
      </>
    );
  }

  return {
    title,
    showKindToggle: current === "amount",
    stepKey: current,
    dir,
    onBack:
      current === "review" && !busy
        ? () => {
            haptic.select();
            go("amount", "back");
          }
        : undefined,
    body,
    footer,
    busy,
  };
}
