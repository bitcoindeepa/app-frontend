import type { ActivityItem, ActivityType, BotTransaction } from "@/lib/types";
import type { DcaTransaction } from "@/hooks/query/useTransactionHistory";
import type { SellOrder } from "@/hooks/query/useSell";
import type { BuyOrder } from "@/hooks/query/useBuy";
import { SELL_STATUS_BADGE } from "@/components/dashboard/sell/sell-status";

type StatusDot = NonNullable<ActivityItem["statusDot"]>;

// PayHere transaction statuses, mapped to a dot color and a display label.
const TRANSACTION_STATUS: Record<string, { dot: StatusDot; label: string }> = {
  SUCCESS: { dot: "green", label: "Settled" },
  PENDING: { dot: "orange", label: "Pending" },
  CANCELLED: { dot: "gray", label: "Cancelled" },
  FAILED: { dot: "red", label: "Failed" },
  CHARGEBACK: { dot: "red", label: "Chargeback" },
};

// Purchases whose sats were never credited (or were taken back): their amount
// must not read like a reward.
const NOT_CREDITED_STATUSES = new Set(["CANCELLED", "FAILED", "CHARGEBACK"]);

export const ACTIVITY_ICON: Record<ActivityType, string> = {
  sent: "/emoji/sent.webp",
  received: "/emoji/receive.webp",
  tipjar_sent: "/emoji/tipjar_sent.webp",
  tipjar_received: "/emoji/tipjar_Receive.webp",
  faucet_sent: "/emoji/faucet_sent.webp",
  faucet_received: "/emoji/faucet_received.webp",
  gift_sent: "/emoji/gift_sent.webp",
  gift_received: "/emoji/gift_receive.webp",
  tasks_reward: "/emoji/tasks_reward.webp",
  membership_reward: "/emoji/membership_reward.webp",
  bitcoin_purchase: "/emoji/bitcoin.webp",
  bitcoin_sale: "/emoji/coins.webp",
};

export const ACTIVITY_TITLE: Record<ActivityType, string> = {
  sent: "Sent",
  received: "Received",
  tipjar_sent: "Tipjar Sent",
  tipjar_received: "Tipjar Received",
  faucet_sent: "Faucet Sent",
  faucet_received: "Faucet Received",
  gift_sent: "Gift Sent",
  gift_received: "Gift Received",
  tasks_reward: "Tasks Reward",
  membership_reward: "Membership Reward",
  bitcoin_purchase: "Bitcoin Purchase",
  bitcoin_sale: "Bitcoin Sale",
};

/** An activity row plus display-only extras the shared ActivityItem type doesn't carry. */
export type ActivityEntry = ActivityItem & {
  /** A Lightning payment (not a transfer between bot users): a bolt on the icon */
  lightning?: boolean;
  settlement: ActivityItem["settlement"] & {
    /** LKR taken as fees (gross minus the amount that bought BTC); only when the backend sent it */
    feeLkr?: number;
  };
  /** A one-time buy PayHere hasn't confirmed: tapping the row opens its purchase sheet */
  buyOrderId?: string;
};

export type ActivityCategory = "all" | "transactions" | "tasks" | "plans";

const TRANSACTION_TYPES: ActivityType[] = [
  "sent",
  "received",
  "tipjar_sent",
  "tipjar_received",
  "faucet_sent",
  "faucet_received",
  "gift_sent",
  "gift_received",
  // One-time buys aren't part of a plan
  "bitcoin_purchase",
  "bitcoin_sale",
];

export function getActivityCategory(type: ActivityType): ActivityCategory {
  if (type === "tasks_reward") return "tasks";
  if (type === "membership_reward") return "plans";
  if (TRANSACTION_TYPES.includes(type)) return "transactions";
  return "all";
}

// Each purchase attempt — successful, pending, cancelled, failed, or charged
// back — maps 1:1 onto an activity: "membership_reward" for plan charges,
// "bitcoin_purchase" for one-time buys.
export function mapDcaTransactionToActivityItem(tx: DcaTransaction): ActivityEntry {
  const status = tx.status.toUpperCase();
  const isProcessingSuccess = status === "SUCCESS" && !tx.settled;
  const { dot, label } = isProcessingSuccess
    ? { dot: "orange" as const, label: "Processing" }
    : (TRANSACTION_STATUS[status] ?? { dot: "gray" as const, label: tx.status });

  return {
    id: tx.id,
    type: tx.kind === "ONE_TIME" ? "bitcoin_purchase" : "membership_reward",
    detailLabel:
      tx.kind === "ONE_TIME"
        ? "One-time Buy"
        : tx.package_name
          ? `${tx.package_name} Plan`
          : "Distributed",
    timestamp: tx.created_at,
    sats: tx.satoshis_purchased,
    lkr: tx.gross_amount,
    statusDot: dot,
    notCredited: NOT_CREDITED_STATUSES.has(status),
    settlement: {
      status: label,
      settledOn: tx.created_at,
      btcSats: tx.satoshis_purchased,
      btcPriceLkr: tx.btc_price_at_purchase,
      // net_amount is 0 on older rows: no fee shown rather than a wrong one
      feeLkr:
        tx.net_amount > 0 && tx.gross_amount >= tx.net_amount
          ? tx.gross_amount - tx.net_amount
          : undefined,
      transactionId: tx.id,
    },
  };
}

// A one-time checkout PayHere hasn't confirmed yet: shown from the moment the
// member is back from PayHere, until the purchase replaces it (or the checkout
// expires unpaid). No sats yet, so the amount column reads "Confirming";
// tapping it opens the purchase's live status sheet.
export function mapPendingBuyToActivityItem(order: BuyOrder): ActivityEntry {
  return {
    id: `buy-order-${order.order_id}`,
    type: "bitcoin_purchase",
    detailLabel: "One-time Buy",
    timestamp: order.created_at,
    sats: 0,
    lkr: order.amount_lkr,
    statusDot: "orange",
    settlement: {
      status: "Confirming",
      settledOn: order.created_at,
      btcSats: 0,
      transactionId: order.order_id,
    },
    buyOrderId: order.order_id,
  };
}

const SELL_BADGE_DOT: Record<
  (typeof SELL_STATUS_BADGE)[keyof typeof SELL_STATUS_BADGE]["variant"],
  StatusDot
> = {
  active: "green",
  pending: "orange",
  negative: "red",
  soft: "gray",
};

// A sale from the member's history: sats out of the wallet, LKR to their
// bank. A refunded sale's sats came back (that transfer is listed on its own),
// so it reads as not taken.
/** `memo`: the memo of the bot transfer that paid this sale (hidden from the list as a duplicate). */
export function mapSellOrderToActivityItem(order: SellOrder, memo?: string): ActivityItem {
  const { label, variant } = SELL_STATUS_BADGE[order.status] ?? {
    label: order.status,
    variant: "soft" as const,
  };
  return {
    id: `sell-${order.id}`,
    type: "bitcoin_sale",
    detailLabel: "Sold to bank",
    timestamp: order.createdAt,
    sats: -order.sats,
    lkr: order.amountLkr,
    statusDot: SELL_BADGE_DOT[variant],
    notCredited: order.status === "REFUNDED",
    settlement: {
      status: label,
      settledOn: order.completedAt ?? order.createdAt,
      btcSats: order.sats,
      btcPriceLkr: order.btcLkrRate,
      memo: memo || undefined,
      transactionId: order.id,
    },
  };
}

// A bot-relayed sats transfer to/from another Telegram user maps onto the
// "sent"/"received" activity type based on `direction`.
// The bot API's amount_lkr is typed as a formatted string ("1,234.50") but
// may arrive as a number or null — handle all three instead of throwing.
function parseLkr(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  return Number(value.replace(/,/g, "")) || 0;
}

/**
 * The note from a bot transfer's memo, without the bot's wrapper, which names
 * both people by their Telegram usernames (never shown in the app):
 * "💸 P2P Send from @a to @b. Memo: lunch" → "lunch"; "💰 Collect by @w from
 * @u." → none. A memo the bot didn't wrap (a Lightning payer's note) is kept.
 */
export function cleanBotMemo(memo: string | undefined): string | undefined {
  if (!memo) return undefined;
  const wrapped = /^[^\p{L}\p{N}\s]/u.test(memo) && /\b(?:Send|Collect)\b/.test(memo);
  if (!wrapped) return memo;
  const i = memo.indexOf(" Memo: ");
  return i === -1 ? undefined : memo.slice(i + " Memo: ".length).trim() || undefined;
}

const BOT_STATUS: Record<"success" | "pending" | "failed", { dot: StatusDot; label: string }> = {
  success: { dot: "green", label: "Completed" },
  pending: { dot: "orange", label: "Pending" },
  failed: { dot: "red", label: "Failed" },
};

export function mapBotTransactionToActivityItem(tx: BotTransaction): ActivityEntry {
  const isOutgoing = tx.direction === "outgoing";
  const isLightning = tx.type === "lightning";
  // Our @username only: never the Telegram username the bot also sends (to_user/from_user).
  // Lightning has no other user at all.
  const counterparty = isLightning
    ? undefined
    : tx.counterparty_username?.replace(/^@/, "") || undefined;
  const lkr = parseLkr(tx.amount_lkr);
  const memo = cleanBotMemo(tx.memo);
  // Lightning rows all have id 0: the payment hash is what tells them apart
  const ref = tx.id ? String(tx.id) : tx.payment_hash || `${tx.time}-${tx.amount}`;
  const status = BOT_STATUS[tx.status ?? (tx.success ? "success" : "failed")] ?? BOT_STATUS.failed;

  return {
    id: `bot-${ref}`,
    type: isOutgoing ? "sent" : "received",
    counterparty,
    detailLabel: isLightning ? (memo ? `Lightning · ${memo}` : "Lightning") : undefined,
    lightning: isLightning,
    timestamp: tx.time,
    sats: isOutgoing ? -tx.amount : tx.amount,
    lkr,
    statusDot: status.dot,
    // Failed: the sats never moved, so it can't read as a send or a receipt
    notCredited: tx.status === "failed" || (!tx.status && !tx.success),
    settlement: {
      status: status.label,
      settledOn: tx.time,
      btcSats: tx.amount,
      feeSats: isLightning && isOutgoing && (tx.fee ?? 0) > 0 ? tx.fee : undefined,
      memo,
      transactionId: ref,
    },
  };
}
