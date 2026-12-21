/**
 * Web only: "Set up your wallet". A member who signed in on the web with
 * CeyPass has no wallet until they choose one (no wallet is made silently):
 * link their Telegram wallet, or use a web wallet (`POST /wallets/web`).
 * Until then `GET /user/me` says `wallet_status: "none"` and money actions
 * answer 409 `wallet_required` (fetchy calls `walletRequired`), which opens
 * the set-up sheet over whatever they were doing. Prices, KYC and bank
 * accounts keep working.
 */

/** When the latest 409 wallet_required came (ms), null when none since the last clear */
let requiredAt: number | null = null;
const listeners = new Set<() => void>();

const emit = (next: number | null) => {
  requiredAt = next;
  listeners.forEach((notify) => notify());
};

export function subscribeWalletSetup(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export const getWalletRequiredAt = (): number | null => requiredAt;
export const getServerWalletRequiredAt = (): number | null => null;

/** The backend answered 409 wallet_required (fetchy) */
export function walletRequired(): void {
  emit(Date.now());
}

/** They have a wallet now (made one, or a fresh /user/me says so) */
export function clearWalletRequired(): void {
  if (requiredAt === null) return;
  emit(null);
}

/**
 * Whether to ask them to set up a wallet: on the web, when `/user/me` says
 * they have none, or a call answered 409 wallet_required after that
 * `/user/me` was fetched (an older one saying "ready" doesn't count).
 */
export function walletSetupNeeded({
  web,
  walletStatus,
  meUpdatedAt,
  requiredAt,
}: {
  web: boolean;
  walletStatus: "none" | "ready" | undefined;
  /** When `/user/me` was fetched (ms), 0 when it wasn't */
  meUpdatedAt: number;
  requiredAt: number | null;
}): boolean {
  if (!web) return false;
  if (walletStatus === "none") return true;
  return requiredAt !== null && requiredAt >= meUpdatedAt;
}
