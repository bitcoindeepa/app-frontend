/**
 * Thin fetch wrapper for client-side requests (used as TanStack Query's queryFn/mutationFn).
 *
 * - Paths not starting with "/api/" go to the backend (NEXT_PUBLIC_API_BASE_URL),
 *   e.g. fetchy.get("/package"), with credentials (the web session cookie).
 *   "/api/*" stays on this Next.js app.
 * - Web: the HttpOnly session cookie goes along by itself. Mini App: the
 *   session token is added as a Bearer header.
 * - A 401 from the backend ends that session (useSession): web users go back
 *   to sign-in, the Mini App signs in again from initData.
 * - Sends/parses JSON; empty responses (e.g. 204) resolve to undefined.
 * - A 403 passkey_required locks the app (lib/app-lock.ts): the lock screen
 *   asks for the passkey, then the user can retry.
 * - A 403 ceypass_required shows the Mini App's CeyPass gate (lib/ceypass-gate.ts).
 * - A 403 account_on_hold shows its on-hold screen (Mini App and web).
 * - A 409 wallet_required (web, no wallet yet) asks them to set one up (lib/wallet-setup.ts).
 * - Web: sends this tab's wallet as X-Wallet-Id (lib/wallet-pick.ts). A 404
 *   wallet_not_found drops that pick; a read is then tried once more on the
 *   member's first wallet. Anything else isn't retried (it could move money
 *   from a wallet the screen didn't show): it fails with WALLET_GONE_MESSAGE.
 * - Throws FetchyError (message + HTTP status) on non-OK responses, so TanStack
 *   Query sees them as errors.
 * - Bypasses the browser HTTP cache — TanStack Query owns caching.
 * - putRaw: sends a file to a presigned storage URL (not JSON, no token).
 */

import { API_BASE_URL } from "@/lib/constants";
import { getMiniAppToken, onUnauthorized } from "@/lib/auth";
import { passkeyRequired } from "@/lib/app-lock";
import { accountOnHold, ceyPassRequired } from "@/lib/ceypass-gate";
import { walletRequired } from "@/lib/wallet-setup";
import { clearWalletPick, getWalletPick } from "@/lib/wallet-pick";

type FetchOptions = Omit<RequestInit, "headers" | "body"> & {
  headers?: Record<string, string>;
};

export class FetchyError extends Error {
  constructor(
    message: string,
    public status: number,
    /** The backend's error code, when it sends one (e.g. "relogin_required") */
    public code?: string,
    /** The parsed error body */
    public data?: unknown
  ) {
    super(message);
    this.name = "FetchyError";
  }
}

// Backend paths: a single leading "/" (not "//", which is protocol-relative
// and would hit another host), excluding this app's own "/api/" routes.
const isBackendPath = (url: string) => /^\/(?!\/)/.test(url) && !url.startsWith("/api/");
const isAllowedUrl = (url: string) => url.startsWith("/api/") || /^https?:\/\//.test(url);

/** A money action on a wallet the backend no longer knows (404 wallet_not_found) */
export const WALLET_GONE_MESSAGE =
  "That wallet isn't available any more. Check the wallet and try again.";

async function request<T>(
  method: string,
  url: string,
  body?: unknown,
  options: FetchOptions = {},
  /** Already tried once with this tab's wallet, which the backend didn't know */
  walletRetry = false
): Promise<T> {
  const { headers, ...rest } = options;
  const backend = isBackendPath(url);
  if (!backend && !isAllowedUrl(url)) {
    throw new Error(`fetchy: unsupported URL "${url}"`);
  }
  if (backend && !API_BASE_URL) {
    throw new Error("fetchy: NEXT_PUBLIC_API_BASE_URL is not set");
  }
  const token = backend ? getMiniAppToken() : null;
  // Web (no Mini App token): this tab's wallet. The Mini App's is its Telegram account's.
  const wallet = backend && !token && !walletRetry ? getWalletPick() : null;

  const response = await fetch(backend ? `${API_BASE_URL}${url}` : url, {
    cache: "no-store",
    credentials: backend ? "include" : "same-origin",
    ...rest,
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(wallet ? { "X-Wallet-Id": wallet } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await response.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = text;
  }

  // A 401 means our session is gone (403 relogin_required is not, but guard
  // the code anyway: it must never sign the user out). Ends only the session
  // this request used — a new one may have started while it was in flight.
  const code = (data as { code?: unknown } | undefined)?.code;
  if (backend && response.status === 401 && code !== "relogin_required") {
    onUnauthorized(token);
  }
  // The member has a passkey and this web session hasn't unlocked with it
  // (or its unlock ran out): show the lock screen. The caller still gets the error.
  if (backend && response.status === 403 && code === "passkey_required") {
    passkeyRequired();
  }
  // Mini App: the backend requires CeyPass and this member hasn't connected
  // it. CeyPassGate covers the app with the connect screen.
  if (backend && response.status === 403 && code === "ceypass_required") {
    ceyPassRequired();
  }
  // CeyPass put their account on hold (Mini App and web): the gate says so
  if (backend && response.status === 403 && code === "account_on_hold") {
    accountOnHold();
  }
  // Web: a money action before they chose a wallet: "Set up your wallet"
  if (backend && response.status === 409 && code === "wallet_required") {
    walletRequired();
  }
  // This tab's wallet is gone (closed, or not this member's): forget it. A
  // read shows the first wallet instead; anything else stops, nothing moved.
  const walletGone = !!wallet && response.status === 404 && code === "wallet_not_found";
  if (walletGone) {
    clearWalletPick();
    if (method === "GET") return request<T>(method, url, body, options, true);
  }

  if (!response.ok) {
    const body = data as { message?: string | string[]; code?: unknown } | undefined;
    const raw = body?.message;
    const message = Array.isArray(raw) ? raw.join(", ") : raw;
    throw new FetchyError(
      walletGone ? WALLET_GONE_MESSAGE : message || `Request failed with status ${response.status}`,
      response.status,
      typeof body?.code === "string" ? body.code : undefined,
      data
    );
  }

  return data as T;
}

/**
 * PUT a file to an absolute URL as-is (no JSON, no auth header), e.g. a
 * presigned storage upload URL. Throws FetchyError on non-OK responses.
 */
async function putRaw(url: string, body: Blob, headers: Record<string, string> = {}) {
  // https only, except a local S3 server (e.g. MinIO) during development
  if (!/^https:\/\//.test(url) && !/^http:\/\/localhost(:\d+)?\//.test(url)) {
    throw new Error("fetchy.putRaw: only absolute https URLs are allowed");
  }
  const response = await fetch(url, { method: "PUT", cache: "no-store", headers, body });
  if (!response.ok) {
    throw new FetchyError(`Upload failed with status ${response.status}`, response.status);
  }
}

const fetchy = {
  get: <T>(url: string, options?: FetchOptions) => request<T>("GET", url, undefined, options),
  post: <T, B = unknown>(url: string, body?: B, options?: FetchOptions) =>
    request<T>("POST", url, body, options),
  put: <T, B = unknown>(url: string, body?: B, options?: FetchOptions) =>
    request<T>("PUT", url, body, options),
  patch: <T, B = unknown>(url: string, body?: B, options?: FetchOptions) =>
    request<T>("PATCH", url, body, options),
  delete: <T>(url: string, options?: FetchOptions) => request<T>("DELETE", url, undefined, options),
  putRaw,
};

export default fetchy;
