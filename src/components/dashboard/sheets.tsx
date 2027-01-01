"use client";

import { createContext, use, useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useToast } from "@/components/ui/toast";
import { SELL_DISABLED, SELL_PAUSED_TOAST } from "@/lib/kill-switch";

export type TradeKind = "buy" | "sell";

interface SheetsContextValue {
  /** Profile & settings sheet (avatar in the header). */
  openSettings: () => void;
  /** Buy / Sell keypad flow (wallet quick actions). */
  openTrade: (kind: TradeKind) => void;
  /** Send sats to another Bitcoin Deepa user. */
  openSend: () => void;
  /** Pay a Lightning invoice from this wallet. */
  openPayInvoice: () => void;
  /** Receive sats with a Lightning invoice (QR code). */
  openReceive: () => void;
  /** The add-bank-account form, straight away (not via settings). */
  openAddBank: () => void;
  /** LKR / USD / BTC / sats calculator (Total value card). */
  openCalculator: () => void;
  /** A one-time buy's status (back from PayHere, or a pending buy in Activity). */
  openPurchase: (orderId: string, options?: { cancelled?: boolean }) => void;
}

const SheetsContext = createContext<SheetsContextValue | null>(null);

// The sheets' code loads on first open, not with the page.
const SettingsSheet = dynamic(() => import("./settings/SettingsSheet"), { ssr: false });
const TradeSheet = dynamic(() => import("./trade/TradeSheet"), { ssr: false });
const SendSheet = dynamic(() => import("./send/SendSheet"), { ssr: false });
const PayInvoiceSheet = dynamic(() => import("./send/PayInvoiceSheet"), { ssr: false });
const ReceiveSheet = dynamic(() => import("./receive/ReceiveSheet"), { ssr: false });
const AddBankAccountSheet = dynamic(
  () => import("./profile/AddBankAccountSheet").then((m) => m.AddBankAccountSheet),
  { ssr: false }
);
const CalculatorSheet = dynamic(() => import("./calculator/CalculatorSheet"), { ssr: false });
const PurchaseSheet = dynamic(() => import("./buy/PurchaseSheet"), { ssr: false });

/** App-level sheets any dashboard screen can open. Mounted once in the dashboard layout. */
export function SheetsProvider({ children }: { children: React.ReactNode }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);
  const [trade, setTrade] = useState<{ open: boolean; kind: TradeKind; key: number } | null>(null);
  const [send, setSend] = useState<{ open: boolean; key: number } | null>(null);
  const [invoice, setInvoice] = useState<{ open: boolean; key: number } | null>(null);
  const [receive, setReceive] = useState<{ open: boolean; key: number } | null>(null);
  const [addBank, setAddBank] = useState<{ open: boolean; key: number } | null>(null);
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcMounted, setCalcMounted] = useState(false);
  const [purchase, setPurchase] = useState<{
    open: boolean;
    orderId: string;
    cancelled: boolean;
    key: number;
  } | null>(null);

  const openSettings = useCallback(() => {
    setSettingsMounted(true);
    setSettingsOpen(true);
  }, []);
  const toast = useToast();
  const openTrade = useCallback(
    (kind: TradeKind) => {
      // Selling paused (lib/kill-switch): say so instead of opening the sheet.
      if (kind === "sell" && SELL_DISABLED) return void toast(SELL_PAUSED_TOAST);
      setTrade((t) => ({ open: true, kind, key: (t?.key ?? 0) + 1 }));
    },
    [toast]
  );

  const openSend = useCallback(() => setSend((s) => ({ open: true, key: (s?.key ?? 0) + 1 })), []);
  const openPayInvoice = useCallback(
    () => setInvoice((s) => ({ open: true, key: (s?.key ?? 0) + 1 })),
    []
  );

  const openReceive = useCallback(
    () => setReceive((s) => ({ open: true, key: (s?.key ?? 0) + 1 })),
    []
  );

  const openAddBank = useCallback(
    () => setAddBank((b) => ({ open: true, key: (b?.key ?? 0) + 1 })),
    []
  );

  // Kept mounted after closing, like Settings: reopening shows the last amount typed.
  const openCalculator = useCallback(() => {
    setCalcMounted(true);
    setCalcOpen(true);
  }, []);

  const openPurchase = useCallback(
    (orderId: string, options?: { cancelled?: boolean }) =>
      setPurchase((p) => ({
        open: true,
        orderId,
        cancelled: options?.cancelled ?? false,
        key: (p?.key ?? 0) + 1,
      })),
    []
  );

  const value = useMemo(
    () => ({
      openSettings,
      openTrade,
      openSend,
      openPayInvoice,
      openReceive,
      openAddBank,
      openCalculator,
      openPurchase,
    }),
    [
      openSettings,
      openTrade,
      openSend,
      openPayInvoice,
      openReceive,
      openAddBank,
      openCalculator,
      openPurchase,
    ]
  );

  return (
    <SheetsContext value={value}>
      {children}
      {settingsMounted && <SettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} />}
      {trade && (
        <TradeSheet
          // A fresh flow every time it's opened.
          key={`trade-${trade.key}`}
          open={trade.open}
          initialKind={trade.kind}
          onOpenChange={(open) => setTrade((t) => (t ? { ...t, open } : t))}
        />
      )}
      {send && (
        <SendSheet
          // A fresh payment (and payment key) every time it's opened.
          key={`send-${send.key}`}
          open={send.open}
          onOpenChange={(open) => setSend((s) => (s ? { ...s, open } : s))}
        />
      )}
      {invoice && (
        <PayInvoiceSheet
          // A fresh payment (and payment key) every time it's opened.
          key={`invoice-${invoice.key}`}
          open={invoice.open}
          onOpenChange={(open) => setInvoice((s) => (s ? { ...s, open } : s))}
        />
      )}
      {receive && (
        <ReceiveSheet
          // A fresh invoice every time it's opened.
          key={`receive-${receive.key}`}
          open={receive.open}
          onOpenChange={(open) => setReceive((s) => (s ? { ...s, open } : s))}
        />
      )}
      {addBank && (
        <AddBankAccountSheet
          // A blank form every time it's opened.
          key={`bank-${addBank.key}`}
          open={addBank.open}
          onOpenChange={(open) => setAddBank((b) => (b ? { ...b, open } : b))}
        />
      )}
      {calcMounted && <CalculatorSheet open={calcOpen} onOpenChange={setCalcOpen} />}
      {purchase && (
        <PurchaseSheet
          key={`purchase-${purchase.key}`}
          orderId={purchase.orderId}
          cancelled={purchase.cancelled}
          open={purchase.open}
          onOpenChange={(open) => setPurchase((p) => (p ? { ...p, open } : p))}
          onBuyAgain={() => openTrade("buy")}
        />
      )}
    </SheetsContext>
  );
}

export function useSheets() {
  const ctx = use(SheetsContext);
  if (!ctx) throw new Error("useSheets must be used inside SheetsProvider");
  return ctx;
}
