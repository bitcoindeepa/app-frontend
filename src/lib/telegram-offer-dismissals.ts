"use client";

/**
 * "Not now" on a Telegram wallet offer: remembered in this browser only
 * (localStorage), as a list of Telegram IDs. Another browser asks again.
 */
const KEY = "bd:telegram-offers-dismissed";

const listeners = new Set<() => void>();
let cache: { raw: string | null; ids: readonly string[] } = { raw: null, ids: [] };

function read(): readonly string[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    // storage blocked: nothing remembered
  }
  if (raw === cache.raw) return cache.ids;
  let ids: string[] = [];
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === "string");
  } catch {
    // not ours: start again
  }
  cache = { raw, ids };
  return ids;
}

export const getDismissedOffers = (): readonly string[] => read();
export const getServerDismissedOffers = (): readonly string[] => [];

export function subscribeDismissedOffers(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function dismissOffer(telegramId: string): void {
  const ids = read();
  if (ids.includes(telegramId)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([...ids, telegramId]));
  } catch {
    // storage blocked: the card comes back next visit
  }
  for (const listener of listeners) listener();
}
