"use client";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { startCeyPassLogin } from "@/lib/auth";
import { API_BASE_URL } from "@/lib/constants";
import { haptic } from "@/platform";

/**
 * "Sign in with CeyPass" (the shared Ceylon Cash account) for the web: a
 * full-page redirect to the backend's /auth/ceypass/start, which sends the
 * browser to CeyPass and back with the same HttpOnly session cookie as the
 * Telegram login. A member who connected CeyPass in Settings comes back as
 * themselves; anyone else gets a new account (without Telegram).
 */
export function CeyPassLoginButton({ className }: { className?: string }) {
  const toast = useToast();
  return (
    <Button
      variant="secondary"
      className={className}
      onClick={() => {
        // Same guard as the Telegram button: without it this would be a 404 of our own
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
