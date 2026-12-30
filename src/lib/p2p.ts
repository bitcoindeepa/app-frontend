/** Sending sats from the user's own bot wallet to another bot user (backend /p2p/*). */

export type P2pTransferStatus =
  | "processing"
  | "awaiting_confirmation"
  | "in_flight"
  | "completed"
  | "failed"
  | "cancelled"
  | "expired";

/**
 * A member found by their Bitcoin Deepa @username (our DB). `name` is
 * masked ("Nimal S."); the send goes to `telegram_id`.
 */
export interface P2pRecipient {
  telegram_id: number;
  username?: string;
  name?: string | null;
  avatar_seed?: string | null;
}

export interface P2pMe {
  telegram_id: number;
  username?: string;
  name?: string;
  /** What the user can send: the wallet minus savings pots */
  balance: number;
  balance_lkr?: string;
  /** Sats in savings pots, read with balance. Missing on older bots. */
  pot_balance?: number;
  limits: {
    max_amount: number;
    daily_limit: number;
    daily_used: number;
    daily_remaining: number;
    /** Above what's left of this today, the user confirms in the bot chat */
    confirm_threshold: number;
    unconfirmed_remaining: number;
  };
}

/** Optional fields are left out by the bot when empty. */
export interface P2pTransfer {
  id: string;
  /** internal: to another member; invoice: a Lightning invoice paid (no `to`) */
  kind: "internal" | "invoice";
  status: P2pTransferStatus;
  amount: number;
  /**
   * What the sats were worth when sent: our BTC/LKR rate at created_at
   * (backend, from its rate log). Null when no rate was logged near then.
   */
  value_lkr?: number | null;
  memo?: string;
  to?: P2pRecipient;
  /** Why it failed / was cancelled / expired (user-facing) */
  error?: string;
  /** Until when it can be confirmed in the bot chat */
  confirm_by?: string;
  /** Invoice payments: what the invoice says it is for */
  description?: string;
  /** Invoice payments: the routing fee paid, in sats, once paid */
  fee?: number;
  /** Invoice payments: proof of payment, once paid */
  preimage?: string;
  payment_hash?: string;
  created_at: string;
}

/** What a Lightning invoice asks for (POST /p2p/invoice/decode) */
export interface DecodedInvoice {
  amount: number;
  description?: string;
  payment_hash: string;
  expires_at: string;
  /** Above the per-payment limit: it can't be paid from the app */
  over_limit: boolean;
}

/** An invoice that pays into this wallet (POST /p2p/invoice/create) */
export interface ReceiveInvoice {
  payment_hash: string;
  invoice: string;
  amount: number;
  memo?: string;
  expires_at: string;
}

/** Whether it has been paid (GET /p2p/invoice/:paymentHash) */
export interface ReceiveStatus {
  payment_hash: string;
  status: "pending" | "paid" | "expired";
  amount: number;
  expires_at?: string;
}

/**
 * Between payment checks: while the QR is shown, and once its sheet is closed.
 * The bot allows 30 a minute, shared with a send's checks.
 */
export const RECEIVE_POLL_MS = 3_000;
export const RECEIVE_POLL_CLOSED_MS = 30_000;

/**
 * A pasted or scanned invoice as the bot reads it: no spaces or line breaks,
 * no "lightning:" prefix, lower case
 */
export function normalizeInvoice(input: string): string {
  return input
    .replace(/\s+/g, "")
    .replace(/^lightning:/i, "")
    .toLowerCase();
}

/**
 * Has the shape of a bolt11 invoice (BOLT 11): `ln` + network (mainnet,
 * testnet, signet or regtest) + an optional amount (digits, then m/u/n/p),
 * the separator `1`, then at least a timestamp, signature and checksum
 * (7 + 104 + 6 characters) in bech32's alphabet (no b, i, o or 1).
 * Lower case: run it on normalizeInvoice's output. The bot checks the rest
 * (checksum, signature, expiry, amount).
 */
const BOLT11 =
  /^ln(?:bc|tb|tbs|bcrt)(?:[1-9][0-9]*[munp]?)?1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{117,}$/;

export const looksLikeInvoice = (invoice: string) => BOLT11.test(invoice);

export const FINAL_P2P_STATUSES: P2pTransferStatus[] = [
  "completed",
  "failed",
  "cancelled",
  "expired",
];

/**
 * How often to re-check a transfer (the bot's advice), or false once final:
 * every 2.5s while it runs or waits for Confirm in the bot chat, every 20s
 * while a payment is in flight.
 */
export function p2pPollInterval(status: P2pTransferStatus | undefined): number | false {
  if (!status || FINAL_P2P_STATUSES.includes(status)) return false;
  return status === "in_flight" ? 20_000 : 2_500;
}

/**
 * 403 relogin_required: the bot hasn't linked this user to our session (or
 * it's a pre-update login). A new login links them (reopen the Mini App /
 * log in again on the web). The session itself is still valid.
 */
export const isReloginError = (code: string | undefined) => code === "relogin_required";

/** @name, name or a numeric Telegram ID, as typed */
export const normalizeRecipient = (input: string) => input.trim();

/** "Bob Silva (@bob)", "@bob", "Bob Silva" or the id */
export function recipientLabel(r: P2pRecipient | undefined): string {
  if (!r) return "";
  if (r.name && r.username && r.name !== `@${r.username}`) return `${r.name} (@${r.username})`;
  return r.name || (r.username ? `@${r.username}` : String(r.telegram_id));
}

/**
 * What the bot holds back to pay an invoice: the amount plus up to 2% for
 * routing fees (the bot's AmountWithFeeReserve, rounded the same way)
 */
export function withFeeReserve(sats: number): number {
  return Math.floor((sats * 100 + 97) / 98);
}
