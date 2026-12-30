import { isCleanUrl } from "./urls";

/*
 * Meta Pixel, loaded only after the member accepts, and never inside
 * Telegram (the Mini App's address holds the member's Telegram login).
 *
 * The Pixel reads the address bar itself, so it can't be given a cleaned URL.
 * It only fires while the real URL is already clean (no hash, no ids, campaign
 * params only). A conversion raised on another page waits for a clean one.
 *
 * Event names only: no amounts, ids or user data. Automatic events (button
 * clicks, page metadata) are off, and so is the Pixel's own page view on
 * every history change, which would send /dashboard/send/<id>.
 */

const RAW_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim();
// It goes into a script URL: digits only.
const PIXEL_ID = RAW_ID && /^\d{6,20}$/.test(RAW_ID) ? RAW_ID : undefined;

export const pixelOn = !!PIXEL_ID;

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState?: boolean;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

let loaded = false;
let granted = false;
const pending: Array<{ name: string; custom: boolean }> = [];

function fbq(...args: unknown[]) {
  window.fbq?.(...args);
}

function safeHere() {
  return isCleanUrl(window.location.href);
}

/** Meta's loader, set up in code so calls before fbevents.js arrives are queued. */
function install(id: string) {
  const f = function (...args: unknown[]) {
    if (f.callMethod) f.callMethod(...args);
    else f.queue.push(args);
  } as Fbq;
  f.push = f;
  f.loaded = true;
  f.version = "2.0";
  f.queue = [];
  // No automatic PageView on pushState/replaceState: we send it ourselves, only on clean URLs.
  f.disablePushState = true;
  window.fbq = f;
  if (!window._fbq) window._fbq = f;

  const script = document.createElement("script");
  script.async = true;
  script.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(script);

  fbq("set", "autoConfig", false, id);
  fbq("init", id);
}

export function startPixel(): void {
  // Already running (the banner and the loader both start it on Accept).
  if (!PIXEL_ID || granted) return;
  if (!loaded) {
    install(PIXEL_ID);
    loaded = true;
  } else {
    fbq("consent", "grant");
  }
  granted = true;
  pixelPageView();
}

/** Consent withdrawn: the Pixel stops sending until the member accepts again. */
export function stopPixel(): void {
  if (!loaded) return;
  fbq("consent", "revoke");
  granted = false;
  pending.length = 0;
}

/** A page view, only where the real URL is clean; also sends conversions held for a clean page. */
export function pixelPageView(): void {
  if (!loaded || !granted || !safeHere()) return;
  fbq("track", "PageView");
  for (const e of pending.splice(0)) fbq(e.custom ? "trackCustom" : "track", e.name);
}

/** A conversion by name only. Held until the member is on a clean URL. */
export function pixelEvent(name: string, custom = false): void {
  if (!loaded || !granted) return;
  if (safeHere()) fbq(custom ? "trackCustom" : "track", name);
  else pending.push({ name, custom });
}
