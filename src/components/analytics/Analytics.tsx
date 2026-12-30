"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { usePlatform } from "@/platform";
import {
  analyticsPageView,
  startAnalytics,
  stopAnalytics,
  takeNewMemberSignUp,
  useConsent,
} from "@/lib/analytics";

/**
 * Runs analytics to match the member's choice: before one (sign-in screen
 * included) and after Decline, PostHog counts without cookies and nothing
 * else loads; after Accept (on an earlier visit, or in another tab), all of it.
 * The banner is in the dashboard layout (under the passkey lock). PostHog reports screens
 * itself; GA's and the Meta Pixel's page views are sent from here (a cleaned
 * address for GA, clean URLs only for the Pixel).
 */
export function Analytics() {
  const consent = useConsent();
  const kind = usePlatform().kind;
  const pathname = usePathname();

  // First: a web sign-up's ?new_member=1 must be off the address before the
  // page view below, or the Pixel skips this page (it only fires on clean URLs).
  useEffect(() => {
    takeNewMemberSignUp();
  }, []);

  useEffect(() => {
    // Wait for platform detection: the Pixel never loads inside Telegram.
    if (kind === null) return;
    // undefined: not hydrated yet. null: no choice yet, so cookieless like "declined".
    if (consent === "accepted") startAnalytics({ inTelegram: kind === "telegram" });
    else if (consent !== undefined) stopAnalytics();
  }, [consent, kind]);

  useEffect(() => {
    analyticsPageView();
  }, [pathname]);

  return null;
}
