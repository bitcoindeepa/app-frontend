/**
 * The web "Link your Telegram wallet" step, remembered per member on this
 * device. The backend clears `telegram_question` the same way for "yes" and
 * "no", so the device keeps what it needs: that the member was asked (so the
 * step stays after the question closes, and ticks once they link) and
 * whether they said they don't use Telegram (which hides it for good).
 */
const key = (memberId: string, what: "asked" | "no" | "hint") =>
  `bd:telegram-step:${what}:${memberId}`;

function read(k: string): boolean {
  try {
    return window.localStorage.getItem(k) === "1";
  } catch {
    return false;
  }
}

function write(k: string) {
  try {
    window.localStorage.setItem(k, "1");
  } catch {
    // Private mode: the step then follows the backend's question alone
  }
}

export const telegramStep = {
  wasAsked: (memberId: string) => read(key(memberId, "asked")),
  markAsked: (memberId: string) => write(key(memberId, "asked")),
  saidNo: (memberId: string) => read(key(memberId, "no")),
  markNo: (memberId: string) => write(key(memberId, "no")),
  /** They closed the "uses a different CeyPass account" note */
  hintDismissed: (memberId: string) => read(key(memberId, "hint")),
  dismissHint: (memberId: string) => write(key(memberId, "hint")),
};
