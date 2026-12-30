"use client";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { startCeyPassLogin } from "@/lib/auth";
import { API_BASE_URL } from "@/lib/constants";
import { haptic } from "@/platform";

/**
 * "Sign in with CeyPass" (the shared Ceylon Cash account) for the web: a
 * full-page redirect to the backend's /auth/ceypass/start, which sends the
 * browser to CeyPass and back with an HttpOnly session cookie. The web's
 * main sign-in (there's no Telegram login on the web). A member who connected CeyPass in Settings comes back as
 * themselves; anyone else gets a new account (without Telegram).
 */
export function CeyPassLoginButton({ className }: { className?: string }) {
  const toast = useToast();
  return (
    <Button
      className={className}
      onClick={() => {
        // A build without NEXT_PUBLIC_API_BASE_URL (e.g. a Vercel preview with no
        // Preview env vars) would send this to a page of our own: a 404
        if (!API_BASE_URL) {
          console.error("Sign-in needs NEXT_PUBLIC_API_BASE_URL; this build has none.");
          toast({
            type: "error",
            title: "Sign-in is unavailable on this build",
            description: "Please try again later.",
          });
          return;
        }
        haptic.impact("light");
        startCeyPassLogin("/dashboard?tab=wallet");
      }}
    >
      Sign in with CeyPass
    </Button>
  );
}
