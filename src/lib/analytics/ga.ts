import { cleanPath, cleanUrl } from "./urls";

/*
 * Google Analytics 4, loaded only after the member accepts. The app shares the
 * website's stream in the group property.
 *
 * GA records the address itself, and this property ignores what the page puts
 * in the `config` line, so it is kept away from personal data this way:
 *
 * - In-app navigation: the stream's "Page changes based on browser history
 *   events" is off (GA Admin), and the app sends each page view itself with a
 *   cleaned address (lib/analytics/urls). `set page_location` makes GA's
 *   automatic events (scrolls, outbound clicks, engagement) report that clean
 *   address too.
 * - The first page load: GA sends that page view on its own, with the real
 *   address. The stream's "Redact data" setting removes query keys that hold
 *   personal data (ref, buy_order, username, startapp…), but not ids in the
 *   path, so GA starts only on a page without one.
 * - The hash (the Mini App's Telegram login) is never sent by GA.
 *
 * Every event the app sends carries `product`, the group's product tag. GA's
 * automatic events can't: the property drops it from `config`.
 */

const RAW_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim();
// It goes into a script URL: G- and letters or digits only.
const GA_ID = RAW_ID && /^G-[A-Z0-9]{4,20}$/.test(RAW_ID) ? RAW_ID : undefined;

export const gaOn = !!GA_ID;

const PRODUCT = "bitcoin_deepa";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

type Props = Record<string, string>;

let loaded = false;
let granted = false;
/** The last address GA was given, cleaned. */
let last = "";
/** Events from before GA could start (the member was on a page with an id). */
const pending: Array<{ name: string; props?: Props }> = [];

function gtag(...args: unknown[]) {
  window.gtag?.(...args);
}

const here = () => cleanUrl(window.location.href);
const pathHasId = () => cleanPath(window.location.pathname) !== window.location.pathname;

/** Google's opt-out switch: while set, gtag.js sends nothing. */
function setDisabled(id: string, disabled: boolean) {
  (window as unknown as Record<string, unknown>)[`ga-disable-${id}`] = disabled;
}

/** Google's loader, set up in code so calls before gtag.js arrives are queued. */
function install(id: string) {
  const dataLayer = (window.dataLayer ??= []);
  window.gtag = function () {
    // gtag.js only reads `arguments` objects from the queue, not arrays.
    // eslint-disable-next-line prefer-rest-params
    dataLayer.push(arguments);
  };
  gtag("js", new Date());
  gtag("set", { page_location: here() });
  gtag("config", id);

  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  document.head.appendChild(script);
}

function send(name: string, props?: Props) {
  gtag("event", name, { ...props, product: PRODUCT });
}

/** Consent given. Waits for a page without an id: gaPageView tries again on each navigation. */
export function startGa(): void {
  // Already running (the banner and the consent watcher both start it on Accept).
  if (!GA_ID || (granted && loaded)) return;
  const again = loaded;
  granted = true;
  setDisabled(GA_ID, false);
  if (again) {
    // Accepted again after withdrawing: report the page they're on.
    last = "";
    gaPageView();
    return;
  }
  if (pathHasId()) return;
  install(GA_ID);
  loaded = true;
  // GA reports this first page view itself.
  last = here();
  for (const e of pending.splice(0)) send(e.name, e.props);
}

/** Consent withdrawn: GA sends nothing until the member accepts again. */
export function stopGa(): void {
  if (!GA_ID) return;
  granted = false;
  pending.length = 0;
  setDisabled(GA_ID, true);
}

/** A screen was shown: one page view per clean address. */
export function gaPageView(): void {
  if (!GA_ID || !granted) return;
  if (!loaded) {
    startGa();
    return;
  }
  const url = here();
  if (url === last) return;
  gtag("set", { page_location: url, page_referrer: last });
  send("page_view");
  last = url;
}

/** An app event, with categorical props only. Held until GA has started. */
export function gaEvent(name: string, props?: Props): void {
  if (!GA_ID || !granted) return;
  if (loaded) send(name, props);
  else pending.push({ name, props });
}
