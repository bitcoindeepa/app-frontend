"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { cn } from "cn";
import { Button, Spinner } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { KeyValueList } from "@/components/ui/section";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import {
  DualAmount,
  DualHint,
  Presets,
  useDualAmount,
} from "@/components/dashboard/trade/DualAmount";
import { ErrorRow, ResultHero, ReviewHeader } from "@/components/dashboard/trade/parts";
import { ReloginPrompt } from "@/components/auth/ReloginPrompt";
import { useCreateReceiveInvoice, useP2pMe, useReceiveStatus } from "@/hooks/query/useP2p";
import { useMoneyWallet, walletInText } from "@/hooks/query/useWallets";
import { useWalletMetrics } from "@/hooks/query/useWalletMetrics";
import { useSecondsLeft } from "@/hooks/useSecondsLeft";
import { celebrate } from "@/lib/celebrate";
import { FetchyError } from "@/lib/fetchy";
import { fmtLkrCurrency, fmtSatsUnit } from "@/lib/formatters";
import { isReloginError, type ReceiveInvoice } from "@/lib/p2p";
import { haptic, usePlatform } from "@/platform";

/** "4:05", or "23h 59m" from an hour up */
function fmtLeft(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
    : `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Receive sats: how much and an optional note, then an invoice as a QR code
 * (or copied / shared) that any Lightning wallet can pay, watched until it's
 * paid or expires.
 */
export default function ReceiveSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const platform = usePlatform();
  const toast = useToast();
  const toWallet = useMoneyWallet();
  const { data: me } = useP2pMe(open);
  const create = useCreateReceiveInvoice();
  const { currentBtcPrice } = useWalletMetrics();

  const [invoice, setInvoice] = useState<ReceiveInvoice | null>(null);
  const [left, setLeft] = useState<ReceiveInvoice | null>(null);
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string>();
  const [renewOpen, setRenewOpen] = useState(false);
  const check = useReceiveStatus(invoice, open);
  // The last one they went back from can still be paid: watched like a closed sheet's
  useReceiveStatus(left, false);
  const status = check.data?.status ?? "pending";
  const secondsLeft = useSecondsLeft(invoice?.expires_at);

  const rate = currentBtcPrice || 0; // LKR per BTC
  const lkrFor = (s: number) => (rate > 0 ? (s / 1e8) * rate : 0);
  const d = useDualAmount({
    initial: "sats",
    toSats: (lkr) => (rate > 0 ? Math.floor((lkr / rate) * 1e8) : 0),
    toLkr: lkrFor,
  });
  const max = me?.limits.max_amount;
  const tooMuch = max !== undefined && d.sats > max;
  const amountOk = d.sats > 0 && !tooMuch;

  useEffect(() => {
    if (open && status === "paid") void celebrate();
  }, [open, status]);

  const createInvoice = async () => {
    if (!amountOk || create.isPending) return;
    haptic.impact("light");
    setError(undefined);
    try {
      const note = memo.trim();
      setInvoice(await create.mutateAsync({ amount: d.sats, ...(note ? { memo: note } : {}) }));
    } catch (err) {
      haptic.notify("error");
      if (err instanceof FetchyError && isReloginError(err.code)) setRenewOpen(true);
      else setError(err instanceof FetchyError ? err.message : "Something went wrong. Try again.");
    }
  };

  const share = async (text: string) => {
    try {
      if ((await platform.share({ text })) === "copied") {
        toast({ type: "success", title: "Invoice copied" });
      }
    } catch {
      toast({ type: "error", title: "Couldn't share. Try again." });
    }
  };

  const back = () => {
    haptic.select();
    setLeft(invoice);
    setInvoice(null);
  };

  let step = "form";
  let title = "Receive sats";
  let body: React.ReactNode;
  let footer: React.ReactNode;

  if (invoice && status === "paid") {
    step = "paid";
    title = "Received";
    body = (
      <ResultHero
        visual="party"
        big={fmtSatsUnit(invoice.amount)}
        text={`Added to ${toWallet ? walletInText(toWallet) : "your wallet"}`}
      />
    );
    footer = <Button onClick={() => onOpenChange(false)}>Done</Button>;
  } else if (invoice && status === "expired") {
    step = "expired";
    body = (
      <ResultHero
        visual={{ emoji: "/emoji/animated/cross-mark.webp" }}
        title="This invoice has expired"
        text="Nobody paid it in time. Make a new one to receive these sats."
      />
    );
    footer = <Button onClick={back}>Make a new invoice</Button>;
  } else if (invoice && secondsLeft === 0 && check.isError) {
    // Past its time and we can't ask: don't leave a dead code to be shared
    step = "unknown";
    body = (
      <ResultHero
        visual={{ emoji: "/emoji/animated/cross-mark.webp" }}
        title="Time is up for this invoice"
        text="We can't check it right now. If it was paid in time, the sats will be in your wallet."
      />
    );
    footer = <Button onClick={back}>Make a new invoice</Button>;
  } else if (invoice) {
    step = "qr";
    body = (
      <div className="flex flex-col items-center">
        <ReviewHeader
          caption="Scan to pay"
          big={fmtSatsUnit(invoice.amount)}
          small={rate > 0 ? `≈ ${fmtLkrCurrency(lkrFor(invoice.amount))}` : undefined}
        />
        {/* Dark on white in both themes, or some scanners can't read it */}
        <div className="border-line w-full max-w-[240px] rounded-[20px] border bg-white p-4">
          <QRCodeSVG
            // Upper case makes a smaller, easier to scan code
            value={`lightning:${invoice.invoice}`.toUpperCase()}
            title="Lightning invoice QR code"
            className="block h-auto w-full"
          />
        </div>
        <div className="bg-chip mt-4 flex w-full items-center gap-2 rounded-xl py-1.5 pr-1.5 pl-3.5">
          <span className="min-w-0 grow truncate font-mono text-[13px]">{invoice.invoice}</span>
          <CopyButton value={invoice.invoice} label="invoice" />
        </div>
        <p className="text-ink2 num mt-3 flex items-center gap-2 text-[13px] font-semibold">
          <Spinner className="size-3" />
          Waiting for payment
          {secondsLeft > 0 && ` · ${fmtLeft(secondsLeft)} left`}
        </p>
        <p className="text-ink3 mt-1 text-center text-[12px] font-semibold">
          {check.isError
            ? "We can't check for the payment right now. We'll keep trying."
            : "You can close this. The sats still arrive if it's paid in time."}
        </p>
      </div>
    );
    footer = <Button onClick={() => void share(invoice.invoice)}>Share invoice</Button>;
  } else {
    body = (
      <div className="flex flex-col gap-4 pt-1">
        {error && <ErrorRow>{error}</ErrorRow>}
        <div>
          <DualAmount
            id="receive"
            d={d}
            top={{ unit: "sats", label: "You receive" }}
            bottom={{ unit: "lkr", label: "Worth" }}
            onSubmit={() => void createInvoice()}
            invalid={tooMuch}
          />
          <DualHint invalid={tooMuch}>
            {max !== undefined && `Up to ${fmtSatsUnit(max)} at a time`}
          </DualHint>
          <Presets
            items={[1_000, 5_000, 10_000].map((v) => ({
              label: fmtSatsUnit(v),
              on: d.active === "sats" && d.sats === v,
              disabled: max !== undefined && v > max,
              pick: () => d.set("sats", v),
            }))}
          />
        </div>
        {toWallet && <KeyValueList rows={[{ k: "Sats go to", v: toWallet.label }]} />}
        <div>
          <label
            className="text-ink2 mb-2 block text-[14px] leading-4 font-bold"
            htmlFor="receive-memo"
          >
            Note <span className="text-ink3 font-normal">(optional, the payer sees it)</span>
          </label>
          <input
            id="receive-memo"
            autoComplete="off"
            // An invoice holds 639 bytes of note; a Sinhala or Tamil letter takes 3
            maxLength={100}
            placeholder="What's it for?"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            className="bg-chip text-foreground placeholder:text-ink3 h-[52px] w-full rounded-xl border-0 px-3.5 text-[16px] font-semibold outline-none focus:shadow-[0_0_0_2px_var(--ring)]"
          />
        </div>
      </div>
    );
    footer = (
      <Button disabled={!amountOk} loading={create.isPending} onClick={() => void createInvoice()}>
        Create invoice
      </Button>
    );
  }

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        onBack={step === "qr" ? back : undefined}
        footer={footer}
      >
        <div
          key={step}
          className={cn("px-4", step === "form" ? "animate-in-left" : "animate-in-right")}
        >
          {body}
        </div>
      </Sheet>
      <ReloginPrompt open={renewOpen} onOpenChange={setRenewOpen} />
    </>
  );
}
