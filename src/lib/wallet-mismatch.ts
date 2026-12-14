/**
 * A member with several wallets works with one at a time, and every tab of a
 * browser shares that choice (it's the session's). So a money request names
 * the wallet its screen shows (`wallet_id`, taken when the screen opened), and
 * the backend answers 409 `wallet_mismatch` when that isn't the session's
 * wallet any more (they switched in another tab). Then nothing moved: fetchy
 * calls `walletMismatch`, the error says what happened, and the app reads the
 * wallet again (useRefreshOnWalletMismatch) so the screen shows the current
 * one. It never retries by itself.
 *
 * `epoch` moves on every mismatch and on every switch in this tab: a screen
 * takes its wallet again (useWalletAtOpen) from data fetched after that.
 */

export const WALLET_MISMATCH_MESSAGE =
  "Your wallet changed in another tab. Check the wallet and try again.";

/** When the wallet last changed under this tab (ms), 0 before any change */
let epoch = 0;
/** When the latest 409 wallet_mismatch came (ms), null when none */
let mismatchAt: number | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((fn) => fn());

/** A time after the previous epoch, even within the same millisecond */
const next = () => Math.max(Date.now(), epoch + 1);

export function subscribeWalletEpoch(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export const getWalletEpoch = (): number => epoch;
export const getServerWalletEpoch = (): number => 0;
export const getWalletMismatchAt = (): number | null => mismatchAt;
export const getServerWalletMismatchAt = (): number | null => null;

/** The backend answered 409 wallet_mismatch (fetchy) */
export function walletMismatch(): void {
  epoch = next();
  mismatchAt = epoch;
  notify();
}

/** This tab switched wallet (or made its web wallet) */
export function walletSwitched(): void {
  epoch = next();
  notify();
}

/** Whether data fetched at `fetchedAt` (ms) shows the wallet as it is since the last change */
export const fetchedSinceChange = (fetchedAt: number): boolean => fetchedAt >= epoch;

/** Tests: start over */
export function resetWalletMismatch(): void {
  epoch = 0;
  mismatchAt = null;
  notify();
}
