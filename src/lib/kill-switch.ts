/*
 * Build-time switch to pause selling from the frontend, e.g. while the bank payout APIs are down.
 * Set NEXT_PUBLIC_DISABLE_SELL to "true" (or "1") and redeploy; unset to turn it back on. NEXT_PUBLIC_ vars are
 * inlined at build time, so the name stays written out in full. While it's on, opening Sell (the wallet's Sell tile,
 * the Sell page, the trade sheet's Buy/Sell toggle) shows a toast instead.
 */

const on = (v: string | undefined) => v === "true" || v === "1";

export const SELL_DISABLED = on(process.env.NEXT_PUBLIC_DISABLE_SELL);

export const SELL_PAUSED_TOAST = {
  title: "Selling is temporarily unavailable",
  description: "Please try again later.",
  // The other kind shows a success tick
  type: "error" as const,
};
