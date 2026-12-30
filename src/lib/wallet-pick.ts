import { useSyncExternalStore } from "react";

/**
 * Web: the wallet this browser tab works with. Each tab keeps its own pick
 * (sessionStorage), so switching in one tab never changes another tab's
 * wallet. A new tab starts from the last pick in this browser (localStorage);
 * with none, nothing is sent and the backend uses the member's first wallet.
 *
 * fetchy sends the pick as `X-Wallet-Id` on web backend requests (never in
 * the Mini App: its wallet is its Telegram account's). Wallet-scoped query
 * keys end with it (`withWallet`), so one wallet's data is never shown for
 * another. A pick the backend doesn't know (404 wallet_not_found: closed, or
 * another member's) is dropped.
 */

const TAB_KEY = "bd:wallet";
const LAST_KEY = "bd:last-wallet";

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

function read(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function write(storage: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // Storage off (private mode, quota): the pick lasts until reload
  }
}

const tab = () => window.sessionStorage;
const browser = () => window.localStorage;

/** This tab's wallet id; null: none picked (the backend uses the first wallet) */
export function getWalletPick(): string | null {
  if (typeof window === "undefined") return null;
  const own = read(tab, TAB_KEY);
  if (own) return own;
  // A new tab: start where this browser last was
  const last = read(browser, LAST_KEY);
  if (last) write(tab, TAB_KEY, last);
  return last;
}

export const getServerWalletPick = (): string | null => null;

export function subscribeWalletPick(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** Work with this wallet in this tab (and start new tabs on it) */
export function pickWallet(id: string): void {
  if (getWalletPick() === id) return;
  write(tab, TAB_KEY, id);
  write(browser, LAST_KEY, id);
  notify();
}

/** Forget the pick (the backend didn't know it): back to the first wallet */
export function clearWalletPick(): void {
  const had = getWalletPick() !== null;
  write(tab, TAB_KEY, null);
  write(browser, LAST_KEY, null);
  if (had) notify();
}

/** A wallet-scoped query key: ends with this tab's pick */
export const withWallet = <K extends readonly unknown[]>(key: K) =>
  [...key, getWalletPick() ?? "first"] as const;

/**
 * This tab's pick, rendering again when it changes: a hook whose query key
 * uses `withWallet` calls it, so it moves to the new wallet's key at once.
 */
export const useWalletPick = (): string | null =>
  useSyncExternalStore(subscribeWalletPick, getWalletPick, getServerWalletPick);
