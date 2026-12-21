/**
 * What analytics may see of a URL. PostHog and the Meta Pixel record the full
 * address by default, and ours carry personal data:
 *
 * - the hash: the Mini App launch (`#tgWebAppData=…`) holds the member's
 *   Telegram id, name, username and a signed login hash;
 * - ids in the path: `/dashboard/send/<id>`, `/dashboard/sell/<id>`;
 * - the query: `buy_order`, `order_id`, `ref`, `username`, `sig`,
 *   `return_to`, `login_error`…
 *
 * So the hash is dropped, id segments become `:id`, and the query keeps
 * campaign params only, so ad attribution still works.
 */

/** Query params analytics may keep: campaign attribution only. */
const CAMPAIGN_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "gclid",
  "gbraid",
  "wbraid",
  "fbclid",
  "ttclid",
  "msclkid",
  "twclid",
  "li_fat_id",
]);

/** Routes whose next segment is an id. */
const ID_ROUTES = ["/dashboard/send/", "/dashboard/sell/"];

/** A segment that looks like an id anywhere: a UUID, a long hex or number, or a long mixed token. */
const ID_SEGMENT =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,}|\d{5,}|(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,})$/i;

export function cleanPath(pathname: string): string {
  for (const route of ID_ROUTES) {
    if (pathname.startsWith(route) && pathname.length > route.length) {
      const rest = pathname.slice(route.length).split("/").slice(1);
      return [route + ":id", ...rest].join("/");
    }
  }
  return pathname
    .split("/")
    .map((s) => (ID_SEGMENT.test(s) ? ":id" : s))
    .join("/");
}

/** The URL with the hash dropped, ids replaced and only campaign params kept. Not a URL: returned as is. */
export function cleanUrl(input: string): string {
  if (!input) return input;
  const relative = input.startsWith("/");
  let url: URL;
  try {
    url = relative ? new URL(input, "https://x.invalid") : new URL(input);
  } catch {
    return input;
  }
  url.hash = "";
  url.pathname = cleanPath(url.pathname);
  for (const key of [...url.searchParams.keys()]) {
    if (!CAMPAIGN_PARAMS.has(key.toLowerCase())) url.searchParams.delete(key);
  }
  // `URL` keeps a bare "?" after the last param is deleted.
  const search = url.searchParams.toString();
  const tail = url.pathname + (search ? "?" + search : "");
  return relative ? tail : url.origin + tail;
}

/** True when the URL has nothing to clean: the Meta Pixel, which reads the address bar itself, may fire there. */
export function isCleanUrl(href: string): boolean {
  try {
    const url = new URL(href);
    if (url.hash) return false;
    if (cleanPath(url.pathname) !== url.pathname) return false;
    for (const key of url.searchParams.keys()) {
      if (!CAMPAIGN_PARAMS.has(key.toLowerCase())) return false;
    }
    return true;
  } catch {
    return false;
  }
}
