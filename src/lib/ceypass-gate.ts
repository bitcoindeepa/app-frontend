/**
 * The Mini App's CeyPass gate (local half; the backend is the other half).
 * When the backend requires CeyPass for Mini App members (`GET /auth/ceypass`
 * `required`), a member whose Telegram account isn't linked to CeyPass can't
 * use the app until they connect it:
 * - the Mini App login (`POST /auth/telegram/miniapp`) says so in `ceypass`
 *   (`connect_required`, `conflict` or `unavailable`), and
 * - every other call answers 403 `ceypass_required` (fetchy calls
 *   `ceyPassRequired`), e.g. after a reload, which reuses the saved session
 *   without logging in again.
 * `CeyPassGate` reads this and shows a full-screen screen instead of the app.
 * With the backend's gate off, logins answer `off`/`connected` and no call
 * answers `ceypass_required`, so nothing here changes anything.
 *
 * A member whose CeyPass account is on hold (CeyPass suspended it) gets the
 * login's `on_hold`, or 403 `account_on_hold` from any call, in the Mini App
 * and on the web: the gate shows "Your account is on hold" (no Connect).
 * Once a fresh `GET /user/me` says it isn't on hold any more (CeyPass
 * restored it), `clearOnHold` lets them back in without a reload.
 */

export type CeyPassLoginStatus =
  "off" | "connected" | "connect_required" | "conflict" | "unavailable" | "on_hold";

/** `ceypass` in the Mini App login answer */
export interface CeyPassLoginResult {
  status: CeyPassLoginStatus;
  /** For `conflict`: `ceypass_in_use` | `ceypass_other_account` */
  code?: string;
  /**
   * For `ceypass_in_use` (missing on an older backend):
   * - other_telegram: that CeyPass is used with another Telegram account
   *   (`telegram_username`, no @, null when it has none); `can_switch`: this
   *   account holds nothing, so offer to connect a different CeyPass account
   * - web_account: it's a Bitcoin Deepa account made on the web
   */
  reason?: "other_telegram" | "web_account" | "telegram_removed";
  telegram_username?: string | null;
  can_switch?: boolean;
  /**
   * For `connect_required`: they were connected, but Bitcoin Deepa lost access,
   * or (`reason: "telegram_removed"`) this Telegram account was removed from
   * their CeyPass
   */
  reconnect?: boolean;
}

export interface CeyPassGateSnapshot {
  /** What the latest Mini App login said (null: no login on this page load) */
  login: CeyPassLoginResult | null;
  /** A call answered 403 ceypass_required since the last login */
  required: boolean;
  /** A call answered 403 account_on_hold since the last login */
  onHold: boolean;
}

const EMPTY: CeyPassGateSnapshot = { login: null, required: false, onHold: false };

let snapshot: CeyPassGateSnapshot = EMPTY;
const listeners = new Set<() => void>();

const emit = (next: CeyPassGateSnapshot) => {
  snapshot = next;
  listeners.forEach((notify) => notify());
};

export function subscribeCeyPassGate(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export const getCeyPassGateSnapshot = (): CeyPassGateSnapshot => snapshot;
export const getServerCeyPassGateSnapshot = (): CeyPassGateSnapshot => EMPTY;

/** A Mini App login answered (its `ceypass`, missing on an older backend) */
export function setCeyPassLogin(login: CeyPassLoginResult | null | undefined): void {
  emit({ login: login ?? null, required: false, onHold: false });
}

/** The backend answered 403 ceypass_required (fetchy) */
export function ceyPassRequired(): void {
  if (snapshot.required) return;
  emit({ ...snapshot, required: true });
}

/** The backend answered 403 account_on_hold (fetchy) */
export function accountOnHold(): void {
  if (snapshot.onHold) return;
  emit({ ...snapshot, onHold: true });
}

/**
 * A `GET /user/me` fetched after the hold began says it's over (CeyPass
 * restored the account): drop the hold from the 403 and from the login (a
 * held member is linked, so the login now counts as connected).
 */
export function clearOnHold(): void {
  const loginHeld = snapshot.login?.status === "on_hold";
  if (!snapshot.onHold && !loginHeld) return;
  emit({
    ...snapshot,
    onHold: false,
    login: loginHeld ? { status: "connected" } : snapshot.login,
  });
}

/** CeyPass is connected now: let them in */
export function clearCeyPassGate(): void {
  if (snapshot === EMPTY) return;
  emit(EMPTY);
}

export type CeyPassGateReason = "connect_required" | "conflict" | "unavailable" | "on_hold";

/**
 * Why the gate is shown, or null when it isn't. A login answer only counts
 * while the backend says the gate is on (`requiredByBackend`); a 403
 * ceypass_required is the backend enforcing it, so it always does. On hold
 * (the login's `on_hold`, a 403 account_on_hold) always shows, first.
 */
export function ceyPassGateReason(
  state: CeyPassGateSnapshot,
  requiredByBackend: boolean
): CeyPassGateReason | null {
  const status = state.login?.status;
  if (state.onHold || status === "on_hold") return "on_hold";
  const fromLogin =
    status === "connect_required" || status === "conflict" || status === "unavailable"
      ? status
      : null;
  if (state.required) return fromLogin ?? "connect_required";
  return requiredByBackend ? fromLogin : null;
}
