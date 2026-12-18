"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { haptic, usePlatform } from "@/platform";
import { analyticsOn, setConsent, startAnalytics, track, useConsent } from "@/lib/analytics";

export const PRIVACY_POLICY_URL =
  "https://www.bitcoindeepa.com/privacy-policy#cookies-and-tracking-technologies";

/** Where the banner may show: inside the app, never over the sign-in screen. */
const IN_APP = "/dashboard";

/** How long a member is in the app before being asked: they land on their wallet first. */
export const BANNER_DELAY_MS = 15_000;

/**
 * Asks once before GA, the Meta Pixel and PostHog's anonymous id start
 * (after CeyFi-Web-FE's banner); until then PostHog only counts without
 * cookies. Shows inside the app, above the tab bar, once the member has been
 * there a little while, so neither the sign-in screen nor their first look at
 * the wallet is covered. The choice can be changed in Settings.
 */
export function AnalyticsConsentBanner() {
  const consent = useConsent();
  const platform = usePlatform();
  const pathname = usePathname();
  const inApp = pathname === IN_APP || pathname.startsWith(IN_APP + "/");
  const [due, setDue] = useState(false);

  // Counts from entering the app, across its screens (this component stays mounted).
  useEffect(() => {
    if (!inApp || due) return;
    const timer = setTimeout(() => setDue(true), BANNER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [inApp, due]);

  // Not set up in this build, not hydrated yet, already decided, not in the app, or too soon.
  if (!analyticsOn || consent !== null || platform.kind === null) return null;
  if (!inApp || !due) return null;

  function accept() {
    haptic.impact("light");
    setConsent("accepted");
    startAnalytics({ inTelegram: platform.kind === "telegram" });
    track("analytics_consent_accepted");
  }

  function decline() {
    // The decline itself isn't recorded, on purpose. GA and the Pixel stay off; PostHog keeps counting without cookies.
    haptic.impact("light");
    setConsent("declined");
  }

  return (
    <div
      role="dialog"
      aria-label="Analytics consent"
      aria-modal="false"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-bottom)+76px)] z-50 px-4"
    >
      <Card className="animate-rise pointer-events-auto mx-auto flex max-w-[440px] flex-col gap-3 p-4">
        <p className="text-foreground m-0 text-[13px] leading-snug">
          We use analytics to improve Bitcoin Deepa and measure our ads. No personal data (amounts,
          account numbers or names) is ever sent.{" "}
          <button
            type="button"
            onClick={() => platform.openLink(PRIVACY_POLICY_URL)}
            className="text-ink3 hover:text-foreground underline underline-offset-2"
          >
            Privacy policy
          </button>
        </p>
        <div className="flex gap-2">
          <Button size="sm" className="h-9 flex-1" onClick={accept}>
            Accept
          </Button>
          <Button size="sm" variant="secondary" className="h-9 flex-1" onClick={decline}>
            Decline
          </Button>
        </div>
      </Card>
    </div>
  );
}
