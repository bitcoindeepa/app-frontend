import posthog from "posthog-js";
import type { CaptureResult, Properties } from "posthog-js";
import { cleanUrl } from "./urls";

/*
 * PostHog product analytics, the same way as the website (c15t's PostHog
 * integration): it runs for everyone, but without cookies or storage until the
 * member accepts. In that cookieless mode PostHog counts visitors with a hash
 * of IP and user agent salted daily on its servers, so nothing identifies the
 * device and nobody is followed across days. After Accept it keeps an
 * anonymous id in storage, so a returning member counts once. Decline (or
 * withdrawing in Settings) goes back to cookieless.
 * The project's "Cookieless tracking" setting must stay on, or PostHog drops
 * the cookieless events at ingestion.
 *
 * Nothing personal leaves the device, in either mode:
 * - every URL property ($current_url, $pathname, $referrer, $initial_*,
 *   $session_entry_*…) goes through cleanUrl: no Mini App hash, no ids, no
 *   query beyond campaign params;
 * - autocapture keeps the click, never the text or attributes (screens show
 *   balances, amounts, names and bank accounts), and hrefs in the element
 *   chain are cleaned too;
 * - no session replay, heatmaps (keyed by raw URL), dead clicks, web vitals,
 *   exceptions, surveys or feature flags (the flags request sends the raw
 *   first URL, which before_send can't reach);
 * - no identify(): events stay anonymous.
 */

const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
const HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() || "https://us.i.posthog.com";

export const posthogOn = !!KEY;

/** Property names that hold a URL or a path. */
const URL_PROP = /(url|referrer|pathname)$/i;

function cleanProps(props: Properties | undefined) {
  if (!props) return;
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === "string" && URL_PROP.test(key)) props[key] = cleanUrl(value);
  }
  // Autocapture: the clicked element and its parents, with their hrefs.
  if (typeof props.$elements_chain === "string") {
    props.$elements_chain = props.$elements_chain.replace(
      /(href=")([^"]*)(")/g,
      (_, open: string, href: string, close: string) => open + cleanUrl(href) + close
    );
  }
  // Element text and field values (both off in the config; dropped here too).
  delete props.$el_text;
  delete props.$input_value;
}

/** Runs on every event right before it is sent. */
export function scrubEvent(event: CaptureResult | null): CaptureResult | null {
  if (!event) return event;
  cleanProps(event.properties);
  cleanProps(event.$set);
  cleanProps(event.$set_once);
  return event;
}

let started = false;
let mode: "consented" | "cookieless" | null = null;
/** Events from before PostHog starts (a page's effects run before <Analytics /> starts it). */
let early: { event: string; props?: Record<string, string> }[] = [];

/** After the first start or stop: the mode is set, so they go out in it. */
function flushEarly(): void {
  const list = early;
  early = [];
  for (const { event, props } of list) posthog.capture(event, props);
}

function init(key: string) {
  if (started) return;
  posthog.init(key, {
    api_host: HOST,
    defaults: "2026-08-30",
    person_profiles: "identified_only",
    // Cookieless until opt_in_capturing(); opt_out_capturing() returns to it.
    cookieless_mode: "on_reject",
    before_send: scrubEvent,
    // Clicks only (no change/submit on forms), and never what the element says or holds.
    autocapture: {
      dom_event_allowlist: ["click"],
      capture_copied_text: false,
      capture_value_css_selector_allowlist: [],
    },
    mask_all_text: true,
    mask_all_element_attributes: true,
    // Everything that records more than an event, or sends a raw URL.
    disable_session_recording: true,
    capture_heatmaps: false,
    capture_dead_clicks: false,
    capture_performance: false,
    capture_exceptions: false,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
  });
  started = true;
}

/** Accepted: an anonymous id kept in storage, so a returning member counts once. */
export function startPosthog(): void {
  if (!KEY || mode === "consented") return;
  init(KEY);
  // No "$opt_in" event of its own: the app sends analytics_consent_accepted.
  posthog.opt_in_capturing({ captureEventName: false });
  mode = "consented";
  flushEarly();
}

/** No choice yet, declined, or withdrawn: counted without cookies or storage. */
export function stopPosthog(): void {
  if (!KEY || mode === "cookieless") return;
  init(KEY);
  posthog.opt_out_capturing();
  mode = "cookieless";
  flushEarly();
}

/** Sent in either mode (cookieless before consent). */
export function capturePosthog(event: string, props?: Record<string, string>): void {
  if (!KEY) return;
  if (started && mode) posthog.capture(event, props);
  else early = [...early, { event, props }].slice(-10);
}
