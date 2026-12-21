"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "cn";
import { Button, Spinner } from "@/components/ui/button";
import { KeyValueList, SectionLabel } from "@/components/ui/section";
import { Sheet } from "@/components/ui/sheet";
import { ErrorRow, InfoRow, ReviewHeader } from "@/components/dashboard/trade/parts";
import { ReloginPrompt } from "@/components/auth/ReloginPrompt";
import { isTransferInProgress, SendTransferStatus } from "./SendTransferStatus";
import { useDecodedInvoice, useP2pMe, useP2pTransfer, usePayInvoice } from "@/hooks/query/useP2p";
import { useMoneyWallet } from "@/hooks/query/useWallets";
import { useWalletMetrics } from "@/hooks/query/useWalletMetrics";
import { PasskeyStepError } from "@/lib/passkey";
import { FetchyError } from "@/lib/fetchy";
import { fmtActivityDateTime, fmtLkrCurrency, fmtSatsUnit } from "@/lib/formatters";
import { isReloginError, normalizeInvoice, withFeeReserve, type DecodedInvoice } from "@/lib/p2p";
import { newPaymentKey } from "@/lib/payment-key";
import { haptic } from "@/platform";

type Step = "form" | "review";

/** Why an invoice can't be paid from this wallet now, or undefined when it can */
function blockedReason(
  invoice: DecodedInvoice,
  balance: number,
  limits: { max_amount: number; daily_remaining: number } | undefined,
  now: number
): string | undefined {
  if (Date.parse(invoice.expires_at) <= now) return "This invoice has expired. Ask for a new one.";
  if (invoice.over_limit || (limits && invoice.amount > limits.max_amount)) {
    return limits
      ? `You can pay up to ${fmtSatsUnit(limits.max_amount)} at a time.`
      : "This invoice is above the limit for one payment.";
  }
  if (limits && invoice.amount > limits.daily_remaining) {
    return `You can pay ${fmtSatsUnit(limits.daily_remaining)} more today.`;
  }
  if (withFeeReserve(invoice.amount) > balance) {
    return "Your balance isn't enough for this invoice and its network fee.";
  }
  return undefined;
}

/**
 * Pay a Lightning invoice from this tab's wallet: paste it → review what it
 * asks for → pay (a passkey on the web) → the payment's status, polled until
 * it's final. Works for every wallet, including a web wallet without
 * Telegram. The bot never pays an invoice twice.
 */
export default function PayInvoiceSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const me = useP2pMe(open);
  const { refetch: refetchMe } = me;
  useEffect(() => {
    if (open) void refetchMe();
  }, [open, refetchMe]);
  const fromWallet = useMoneyWallet();
  const pay = usePayInvoice();
  const { currentBtcPrice } = useWalletMetrics();

  const [step, setStep] = useState<Step>("form");
  const [dir, setDir] = useState<"fwd" | "back">("fwd");
  const [typed, setTyped] = useState("");
  const [payError, setPayError] = useState<string>();
  const [transferId, setTransferId] = useState<string | null>(null);
  const [renewOpen, setRenewOpen] = useState(false);
  const invoice = normalizeInvoice(typed);
  const decoded = useDecodedInvoice(invoice);
  const { data: transfer } = useP2pTransfer(transferId ?? "");
  // One key per invoice: Back and Review again after an unknown outcome
  // keeps it, so paying again checks that payment instead of starting one
  const paymentKey = useRef({ invoice: "", key: newPaymentKey() });
  // The clock an invoice's expiry is checked against, moved on while open
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [open]);

  const balance = me.data?.balance ?? 0;
  const limits = me.data?.limits;
  const rate = currentBtcPrice || 0;
  const lkrFor = (s: number) => (rate > 0 ? (s / 1e8) * rate : 0);
  const info = decoded.valid ? decoded.data : undefined;
  // The invoice a payment was already tried for (an unknown outcome). Asking
  // the bot again with its key only looks that payment up, never pays twice,
  // so it is never blocked: if it went through, the fresh balance and limits
  // already count it and would wrongly say it can't be paid
  const [attemptedInvoice, setAttemptedInvoice] = useState<string>();
  const attempted = !!invoice && attemptedInvoice === invoice;
  const blocked =
    info && me.data && !attempted ? blockedReason(info, balance, limits, now) : undefined;
  const ready = !!info && !!me.data && !blocked;
  const busy = pay.isPending;

  const go = (next: Step, d: "fwd" | "back") => {
    setDir(d);
    setStep(next);
  };
  const close = () => onOpenChange(false);

  const toReview = () => {
    if (!ready) return;
    haptic.impact("light");
    // Another invoice: a new payment, so a new key
    if (paymentKey.current.invoice !== invoice) {
      paymentKey.current = { invoice, key: newPaymentKey() };
    }
    setPayError(undefined);
    go("review", "fwd");
  };

  const doPay = useCallback(async (): Promise<"relogin" | void> => {
    haptic.impact("heavy");
    setPayError(undefined);
    try {
      const t = await pay.mutateAsync({ invoice, idempotency_key: paymentKey.current.key });
      haptic.notify(t.status === "failed" ? "error" : "success");
      setTransferId(t.id);
    } catch (err) {
      if (err instanceof PasskeyStepError) {
        if (!err.cancelled) haptic.notify("error");
        setPayError(err.message);
        return;
      }
      haptic.notify("error");
      if (err instanceof FetchyError && isReloginError(err.code)) return "relogin";
      // Paying the same invoice again with the same key is safe: the bot
      // returns this payment instead of paying twice
      const unknown =
        !(err instanceof FetchyError) ||
        err.code === "outcome_unknown" ||
        err.code === "in_progress";
      // It may have gone through: Pay again only looks it up
      if (unknown) setAttemptedInvoice(invoice);
      setPayError(
        unknown
          ? "We couldn't confirm this payment yet. Tap Pay again to check: it won't pay twice."
          : err.message
      );
    }
  }, [invoice, pay]);

  const onPay = async () => {
    if ((await doPay()) === "relogin") setRenewOpen(true);
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        haptic.select();
        setTyped(text);
      }
    } catch {
      // No clipboard access (Telegram's webview, a denied prompt): they paste by hand
    }
  };

  let title = "Pay invoice";
  let body: React.ReactNode;
  let footer: React.ReactNode;

  if (transferId) {
    const inProgress = isTransferInProgress(transfer);
    title = transfer?.status === "completed" ? "Paid" : inProgress ? "Pay invoice" : "Payment";
    body = transfer ? (
      <SendTransferStatus transfer={transfer} celebrateOnArrival />
    ) : (
      <div className="flex flex-col items-center gap-1 py-6 text-center">
        <h2 className="text-[22px] leading-7">Paying</h2>
        <p className="text-ink2 text-[14px] font-semibold">One moment…</p>
      </div>
    );
    footer = (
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
            router.push(`/dashboard/send/${transferId}`);
          }}
        >
          {inProgress ? "We'll keep going. Track this payment" : "View payment"}
        </Button>
      </div>
    );
  } else if (step === "form") {
    let note: React.ReactNode = null;
    let bad = false;
    if (invoice && !decoded.valid) {
      note = "That doesn't look like a Lightning invoice. It starts with lnbc.";
      bad = true;
    } else if (decoded.valid && decoded.isFetching && !info) {
      note = (
        <span className="inline-flex items-center gap-1.5">
          <Spinner className="size-3" /> Reading the invoice…
        </span>
      );
    } else if (decoded.valid && decoded.error instanceof Error) {
      note = decoded.error.message;
      bad = true;
    } else if (blocked) {
      note = blocked;
      bad = true;
    }

    body = (
      <div className="flex flex-col gap-4 pt-1">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <SectionLabel as="label" className="block">
              <span id="invoice-label">Lightning invoice</span>
            </SectionLabel>
            <button
              type="button"
              onClick={() => void paste()}
              className="press text-link border-0 bg-transparent p-0 text-[13px] font-semibold"
            >
              Paste
            </button>
          </div>
          <textarea
            aria-labelledby="invoice-label"
            aria-describedby={note ? "invoice-note" : undefined}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            rows={4}
            placeholder="lnbc…"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="bg-chip text-foreground placeholder:text-ink3 w-full resize-none rounded-xl border-0 p-3.5 font-mono text-[14px] leading-5 break-all outline-none focus:shadow-[0_0_0_2px_var(--ring)]"
          />
          {note && (
            <p
              id="invoice-note"
              aria-live="polite"
              className={cn(
                "mt-1.5 text-[12px] leading-4 font-semibold",
                bad ? "text-loss" : "text-ink3"
              )}
            >
              {note}
            </p>
          )}
        </div>
        {info && (
          <KeyValueList
            rows={[
              { k: "Amount", v: fmtSatsUnit(info.amount) },
              ...(rate > 0 ? [{ k: "Value", v: `≈ ${fmtLkrCurrency(lkrFor(info.amount))}` }] : []),
              ...(info.description ? [{ k: "For", v: info.description }] : []),
            ]}
          />
        )}
        {me.error instanceof Error && <ErrorRow>{me.error.message}</ErrorRow>}
        <p className="text-ink3 text-[12px] leading-4 font-semibold">
          Paste an invoice from any Lightning wallet or shop. Invoices without an amount can&apos;t
          be paid.
        </p>
      </div>
    );
    footer = (
      <Button disabled={!ready} onClick={toReview}>
        {ready && info ? `Review · ${fmtSatsUnit(info.amount)}` : "Review"}
      </Button>
    );
  } else if (step === "review" && info) {
    title = "Review";
    body = (
      <>
        <ReviewHeader
          caption="You pay"
          big={fmtSatsUnit(info.amount)}
          small={rate > 0 ? `≈ ${fmtLkrCurrency(lkrFor(info.amount))}` : undefined}
        />
        <InfoRow>A small Lightning network fee may be added.</InfoRow>
        {blocked ? <ErrorRow>{blocked}</ErrorRow> : payError && <ErrorRow>{payError}</ErrorRow>}
        <KeyValueList
          className="mb-3"
          rows={[
            ...(fromWallet ? [{ k: "From", v: fromWallet.label }] : []),
            { k: "To", v: "Lightning invoice" },
            ...(info.description ? [{ k: "For", v: info.description }] : []),
            { k: "Amount", v: fmtSatsUnit(info.amount) },
            { k: "Expires", v: fmtActivityDateTime(info.expires_at) },
            ...(limits
              ? [
                  {
                    k: "Left today after this",
                    v: fmtSatsUnit(Math.max(0, limits.daily_remaining - info.amount)),
                  },
                ]
              : []),
          ]}
        />
      </>
    );
    footer = (
      <>
        <Button loading={busy} disabled={!busy && !!blocked} onClick={() => void onPay()}>
          Pay {fmtSatsUnit(info.amount)}
        </Button>
        <p className="text-ink3 mt-2 text-center text-[12px] font-semibold">
          This can&apos;t be undone.
        </p>
      </>
    );
  }

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next && busy) return;
          onOpenChange(next);
        }}
        title={title}
        onBack={
          !transferId && step === "review" && !busy
            ? () => {
                haptic.select();
                go("form", "back");
              }
            : undefined
        }
        hideClose={busy}
        footer={footer}
      >
        <div
          key={transferId ? "status" : step}
          className={cn("px-4", dir === "back" ? "animate-in-left" : "animate-in-right")}
        >
          {body}
        </div>
      </Sheet>
      <ReloginPrompt open={renewOpen} onOpenChange={setRenewOpen} />
    </>
  );
}
