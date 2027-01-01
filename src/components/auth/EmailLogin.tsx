"use client";

import "@ceypass/sdk/browser";
import { useRef } from "react";
import type { CeyPassSignIn } from "@ceypass/sdk/browser";
import type { CeyPassSignedIn } from "@/types/ceypass-elements";
import { useTheme } from "@/app/context/theme";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { markJustLoggedIn, markLoginStarted } from "@/lib/app-lock";
import { track } from "@/lib/analytics";
import { refreshWebSession } from "@/lib/auth";
import { API_BASE_URL } from "@/lib/constants";
import { haptic } from "@/platform";

/**
 * "Continue with email": our button, CeyPass's login dialog (the email, its
 * code, then what to share). The backend's /auth/ceypass/* handles each step
 * and sets the session cookie once the code is right; useSession then moves
 * the member on. A CeyPass account with a second factor finishes on CeyPass,
 * in a small window or (on a phone) this tab, which comes back to this page.
 */
export function EmailLogin({ onError }: { onError: (message: string | null) => void }) {
  const dialog = useRef<CeyPassSignIn>(null);
  const toast = useToast();
  const { theme } = useTheme();

  const signedIn = async (event: CustomEvent<CeyPassSignedIn>) => {
    if (event.detail.new_member) track("sign_up", { method: "ceypass" });
    markJustLoggedIn();
    // A new probe: one already running was sent before the cookie existed
    const session = await refreshWebSession({ fresh: true });
    if (session.status === "authenticated") {
      haptic.notify("success");
      return;
    }
    haptic.notify("error");
    onError("You're signed in, but your account couldn't be loaded. Reload the page to continue.");
  };

  return (
    <>
      <Button
        onClick={() => {
          // A build without NEXT_PUBLIC_API_BASE_URL (e.g. a Vercel preview with no
          // Preview env vars) has no backend to log in to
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
          onError(null);
          // For a login that finishes on CeyPass and comes back in this tab
          markLoginStarted();
          dialog.current?.open();
        }}
      >
        Continue with email
      </Button>
      <ceypass-sign-in
        ref={dialog}
        path={`${API_BASE_URL}/auth/ceypass`}
        layout="dialog"
        methods="email"
        theme={theme}
        app-name="Bitcoin Deepa"
        onceypass-signed-in={(event) => void signedIn(event)}
      />
    </>
  );
}
