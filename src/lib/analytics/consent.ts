"use client";

import { useSyncExternalStore } from "react";

/**
 * The member's analytics choice (same as CeyFi-Web-FE's): nothing loads
 * before they accept. Kept in localStorage, per device.
 *
 *   null       = not decided yet (the banner shows)
 *   "accepted" = PostHog, and the Meta Pixel outside Telegram, may load
 *   "declined" = refused or withdrawn: nothing is sent
 */

export const CONSENT_KEY = "bitcoin-deepa-analytics-consent";
const EVENT = "bitcoin-deepa-analytics-consent";

export type ConsentState = "accepted" | "declined" | null;

export function getConsent(): ConsentState {
  try {
    const v = localStorage.getItem(CONSENT_KEY);
    return v === "accepted" || v === "declined" ? v : null;
  } catch {
    return null;
  }
}

export function setConsent(value: "accepted" | "declined"): void {
  try {
    localStorage.setItem(CONSENT_KEY, value);
  } catch {}
  // The banner, Settings and the loader all read this.
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** The current choice, in step across components and tabs. `undefined` while rendering on the server. */
export function useConsent(): ConsentState | undefined {
  return useSyncExternalStore(subscribe, getConsent, () => undefined);
}
