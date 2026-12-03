"use client";

import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/section";
import { useToast } from "@/components/ui/toast";
import { useUserMe } from "@/hooks/query/useUserMe";
import { ceyPassConnectMessage, startCeyPassConnect } from "@/lib/auth";
import { haptic } from "@/platform";
import { Icon } from "./icons";

/** Where CeyPass sends the member back to: the settings page */
const RETURN_TO = "/dashboard/profile";

/**
 * Connect CeyPass (the shared Ceylon Cash account) to this account, so
 * "Sign in with CeyPass" signs them in here instead of making a new account.
 * A full-page trip to CeyPass and back (web sessions only); the session stays
 * as it is. It comes back with ?ceypass=connected or ?ceypass_error=<code>,
 * shown once as a toast and then dropped from the address.
 */
export function CeyPassRow() {
  const { data: me } = useUserMe();
  const toast = useToast();
  // Once per page load, whatever re-renders
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const url = new URL(window.location.href);
    const connected = url.searchParams.get("ceypass") === "connected";
    const error = url.searchParams.get("ceypass_error");
    if (!connected && error === null) return;
    url.searchParams.delete("ceypass");
    url.searchParams.delete("ceypass_error");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    if (connected) {
      haptic.notify("success");
      toast({ type: "success", title: "CeyPass connected" });
    } else if (error !== "cancelled") {
      // Going back from CeyPass's page isn't an error worth a toast
      haptic.notify("error");
      toast({
        type: "error",
        title: "Couldn't connect CeyPass",
        description: ceyPassConnectMessage(error!),
      });
    }
  }, [toast]);

  const connected = !!me?.ceypass_link_id;
  return (
    <ListRow
      icon={<Icon name="link" className="text-ink2" />}
      title="CeyPass"
      subtitle={
        connected
          ? "Sign in with your Ceylon Cash account"
          : "Use your Ceylon Cash account to sign in"
      }
      after={
        !me ? null : connected ? (
          <Badge variant="active">Connected</Badge>
        ) : (
          <Button
            size="sm"
            onClick={() => {
              haptic.impact("light");
              startCeyPassConnect(RETURN_TO);
            }}
          >
            Connect
          </Button>
        )
      }
    />
  );
}
