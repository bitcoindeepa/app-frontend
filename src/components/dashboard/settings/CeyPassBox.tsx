"use client";

import "@ceypass/sdk/browser";
import { useTheme } from "@/app/context/theme";
import { useSession } from "@/hooks/useSession";
import { API_BASE_URL } from "@/lib/constants";

/**
 * The member's CeyPass picture (web only). It opens CeyPass's profile box:
 * what they share with Bitcoin Deepa, links to CeyPass's own pages, and Log
 * out. "Show my details" there comes back with ?ceypass=signed_in|denied|failed,
 * which the box reads and drops by itself.
 */
export function CeyPassBox({ manageUrl }: { manageUrl: string }) {
  const { theme } = useTheme();
  const { logout } = useSession();
  return (
    <ceypass-profile
      path={`${API_BASE_URL}/auth/ceypass`}
      theme={theme}
      app-name="Bitcoin Deepa"
      ceypass-url={new URL(manageUrl).origin}
      // The backend ended the session already: this clears the app's side
      onceypass-signed-out={() => void logout().catch(() => {})}
    />
  );
}
