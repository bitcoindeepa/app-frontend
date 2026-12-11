import { TELEGRAM_MINI_APP_DEEP_LINK, TELEGRAM_MINI_APP_URL } from "@/lib/constants";

/**
 * A link to the Mini App ("Prefer Telegram?", "Already use Bitcoin Deepa in
 * Telegram?") opens the Mini App itself, not the bot chat. On a phone
 * the tg:// link goes straight into the Telegram app (an installed PWA would
 * otherwise bounce through Safari's t.me page); if Telegram isn't installed
 * the page stays visible, so fall back to the t.me link after a moment. On a
 * computer the t.me link opens in a new tab (Telegram Desktop or Web).
 *
 * Safari asks "Open in Telegram?" first, and the page stays visible while it
 * does, so visibilitychange alone can't tell a slow tap from no Telegram: the
 * dialog takes focus (blur), and leaving fires pagehide/visibilitychange. Any
 * of those cancels the fallback, so a slow tap never ends on the t.me page.
 *
 * In the installed app the fallback navigates the app itself to t.me; that's
 * outside the app's scope, so the system shows it in an in-app browser
 * (intended: Telegram Web is the only way in without the Telegram app).
 */
export function openMiniApp(e: React.MouseEvent<HTMLAnchorElement>, isMobile: boolean) {
  if (!isMobile) return;
  e.preventDefault();
  let left = false;
  const onLeave = () => {
    left = true;
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") left = true;
  };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onLeave);
  window.addEventListener("blur", onLeave);
  window.location.href = TELEGRAM_MINI_APP_DEEP_LINK;
  window.setTimeout(() => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", onLeave);
    window.removeEventListener("blur", onLeave);
    if (!left && document.visibilityState === "visible" && document.hasFocus()) {
      window.location.href = TELEGRAM_MINI_APP_URL;
    }
  }, 2500);
}
