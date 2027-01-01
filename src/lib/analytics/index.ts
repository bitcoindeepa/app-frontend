import { getConsent } from "./consent";
import { deleteTrackingCookies } from "./cookies";
import { gaEvent, gaOn, gaPageView, startGa, stopGa } from "./ga";
import { pixelEvent, pixelOn, pixelPageView, startPixel, stopPixel } from "./meta";
import { capturePosthog, posthogOn, startPosthog, stopPosthog } from "./posthog";

export { getConsent, setConsent, useConsent } from "./consent";

/** Analytics is set up in this build (any tool). The banner only shows then. */
export const analyticsOn = posthogOn || pixelOn || gaOn;

/**
 * Every event the app sends. A fixed list, so nothing personal slips in as an
 * event name. Properties are categorical only: never amounts, sats, ids,
 * usernames, names, bank details or anything a member typed.
 */
export type AnalyticsEvent =
  | "analytics_consent_accepted"
  | "plan_checkout_started"
  | "buy_checkout_started"
  | "send_completed"
  | "sale_confirmed"
  | "kyc_started"
  // The group's key events for Bitcoin Deepa (GA: mark them as key events)
  | "sign_up"
  | "subscription_started"
  | "buy_order_completed";

/** App events that are also Meta conversions (name only). */
const META: Partial<Record<AnalyticsEvent, { name: string; custom?: boolean }>> = {
  plan_checkout_started: { name: "InitiateCheckout" },
  buy_checkout_started: { name: "InitiateCheckout" },
  kyc_started: { name: "kyc_started", custom: true },
  sign_up: { name: "CompleteRegistration" },
  subscription_started: { name: "Subscribe" },
  buy_order_completed: { name: "buy_order_completed", custom: true },
};

/**
 * Key events can happen before the member has chosen (a sign-up happens on
 * the sign-in screen; the banner comes later). They are held for this visit
 * (sessionStorage: names and categorical props only) and sent to GA and the
 * Pixel if the member accepts before closing the app; dropped on Decline.
 */
const HELD_KEY = "bitcoin-deepa-analytics-held";
const HOLD: readonly AnalyticsEvent[] = ["sign_up", "subscription_started", "buy_order_completed"];

type Held = { event: AnalyticsEvent; props?: Props };

function session(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function readHeld(): Held[] {
  try {
    const list = JSON.parse(session()?.getItem(HELD_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((h) => HOLD.includes(h?.event)) : [];
  } catch {
    return [];
  }
}

function hold(event: AnalyticsEvent, props?: Props): void {
  try {
    session()?.setItem(HELD_KEY, JSON.stringify([...readHeld(), { event, props }].slice(-10)));
  } catch {
    // Storage full or blocked: the event only reaches PostHog
  }
}

function takeHeld(): Held[] {
  const held = readHeld();
  try {
    session()?.removeItem(HELD_KEY);
  } catch {
    // ignore
  }
  return held;
}

/** Categorical values only, e.g. `{ kind: "switch" }`. */
type Props = Record<string, string>;

let running = false;

/** Consent given: PostHog with its anonymous id, GA, and the Pixel outside Telegram. */
export function startAnalytics({ inTelegram }: { inTelegram: boolean }): void {
  if (!analyticsOn) return;
  running = true;
  startPosthog();
  startGa();
  if (!inTelegram) startPixel();
  // PostHog already has these (it counts before consent too).
  for (const { event, props } of takeHeld()) sendConsented(event, props);
}

/**
 * No choice yet, declined, or withdrawn: GA and the Pixel send nothing;
 * PostHog keeps counting without cookies or storage (as on the website).
 * Withdrawn (they were running): GA's and the Pixel's cookies go too. Not on
 * every declined visit, which would undo a choice made on the website.
 */
export function stopAnalytics(): void {
  const withdrawn = running && getConsent() === "declined";
  running = false;
  if (getConsent() === "declined") takeHeld();
  stopPosthog();
  stopGa();
  stopPixel();
  if (withdrawn) deleteTrackingCookies();
}

/** A screen was shown. PostHog records its own; GA and the Pixel are told here. */
export function analyticsPageView(): void {
  gaPageView();
  pixelPageView();
}

function sendConsented(event: AnalyticsEvent, props?: Props): void {
  gaEvent(event, props);
  const meta = META[event];
  if (meta) pixelEvent(meta.name, meta.custom);
}

export function track(event: AnalyticsEvent, props?: Props): void {
  // PostHog in either mode (cookieless until the member accepts).
  capturePosthog(event, props);
  const consent = getConsent();
  if (running && consent === "accepted") sendConsented(event, props);
  // No choice yet, or accepted but not started yet (a page's effects run
  // before <Analytics /> starts the tools): keep key events for startAnalytics.
  else if (consent !== "declined" && HOLD.includes(event)) hold(event, props);
}

/** The backend's mark on the return from a CeyPass sign-in that created the member */
const NEW_MEMBER_PARAM = "new_member";
/** The name @ceypass/sdk opens CeyPass's small window with */
const CEYPASS_WINDOW = "ceypass-sign-in";

/**
 * A CeyPass sign-in that created the member comes back with ?new_member=1
 * (only then: the backend drops it from any other return). Counted as
 * `sign_up` and taken off the address at once, so a reload or a copied link
 * never counts it again, and the Pixel, which only fires on clean URLs,
 * isn't held back. Not tied to this tab starting the sign-in: a new CeyPass
 * account may confirm its email in another tab and finish there. In CeyPass's
 * small window the page that opened it counts it instead (EmailLogin) and
 * closes the window.
 */
export function takeNewMemberSignUp(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has(NEW_MEMBER_PARAM)) return;
  if (window.opener && window.name === CEYPASS_WINDOW) return;
  url.searchParams.delete(NEW_MEMBER_PARAM);
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  track("sign_up", { method: "ceypass" });
}

const SENT_KEY = "bitcoin-deepa-analytics-sent";

/**
 * Sends `event` once per `key`: on this device (e.g. an order reopened from
 * Activity isn't counted again), or with `visit` only for this visit (a
 * reload of a result page). The key is only kept locally, never sent.
 */
export function trackOnce(
  event: AnalyticsEvent,
  key: string,
  { props, visit = false }: { props?: Props; visit?: boolean } = {}
): void {
  const id = `${event}:${key}`;
  let store: Storage | null = null;
  let sent: string[] = [];
  try {
    store = visit ? window.sessionStorage : window.localStorage;
    const list = JSON.parse(store.getItem(SENT_KEY) ?? "[]");
    if (Array.isArray(list)) sent = list.filter((s) => typeof s === "string");
  } catch {
    // no storage: send anyway
  }
  if (sent.includes(id)) return;
  try {
    store?.setItem(SENT_KEY, JSON.stringify([...sent, id].slice(-50)));
  } catch {
    // ignore
  }
  track(event, props);
}
