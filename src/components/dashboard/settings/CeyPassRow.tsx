"use client";

import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/section";
import { useToast } from "@/components/ui/toast";
import { useCeyPassKyc, useCeyPassManageUrl, useConnectCeyPass } from "@/hooks/query/useCeyPass";
import { ceyPassConnected, useUserMe } from "@/hooks/query/useUserMe";
import { ceyPassConnectMessage } from "@/lib/auth";
import { FetchyError } from "@/lib/fetchy";
import { haptic, usePlatform } from "@/platform";
import { CeyPassBox } from "./CeyPassBox";
import { Icon } from "./icons";

/** Where CeyPass sends the member back to: the settings page */
const RETURN_TO = "/dashboard/profile";

/**
 * Connect CeyPass (the shared Ceylon Cash account) to this account, so
 * "Sign in with CeyPass" signs them in here instead of making a new account.
 * A full-page trip to CeyPass and back (on the web an unlocked session; in
 * the Mini App within its webview); the session stays as it is. It comes back with ?ceypass=connected or
 * ?ceypass_error=<code>, shown once as a toast and then dropped from the
 * address. Once connected it stays connected: CeyPass holds their details,
 * verification and bank accounts, so the row opens CeyPass's profile box (the
 * web) or links to CeyPass's own site (the Mini App).
 * When Bitcoin Deepa lost access (`ceypass_state` needs_reconnect: they
 * stopped sharing with us or deleted that account) it offers Connect again.
 */
export function CeyPassRow() {
  const { data: me } = useUserMe();
  const toast = useToast();
  const platform = usePlatform();
  const connect = useConnectCeyPass();
  const manageUrl = useCeyPassManageUrl();
  // The box's details need the backend's CeyPass API key, like verification does
  const hasBox = useCeyPassKyc() && platform.kind === "web";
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

  const failed = (title: string) => (e: Error) => {
    // A locked app shows the passkey lock; they tap again once unlocked
    if (e instanceof FetchyError && e.code === "passkey_required") return;
    haptic.notify("error");
    toast({
      type: "error",
      title,
      description: ceyPassConnectMessage(e instanceof FetchyError ? (e.code ?? "") : ""),
    });
  };

  const connected = ceyPassConnected(me);
  // Connected once, but Bitcoin Deepa lost access: connect it again
  const reconnect = me?.ceypass_state === "needs_reconnect";
  return (
    <ListRow
      icon={<Icon name="link" className="text-ink2" />}
      title="CeyPass"
      subtitle={
        connected
          ? "Your details and bank accounts"
          : reconnect
            ? "Connect it again to keep going"
            : "Use your Ceylon Cash account to sign in"
      }
      after={
        !me ? null : connected ? (
          manageUrl && hasBox ? (
            <CeyPassBox manageUrl={manageUrl} />
          ) : manageUrl ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                haptic.impact("light");
                platform.openLink(manageUrl);
              }}
            >
              Manage
            </Button>
          ) : (
            <Badge variant="active">Connected</Badge>
          )
        ) : (
          <Button
            size="sm"
            disabled={connect.isPending || connect.isSuccess}
            onClick={() => {
              haptic.impact("light");
              connect.mutate(RETURN_TO, { onError: failed("Couldn't connect CeyPass") });
            }}
          >
            Connect
          </Button>
        )
      }
    />
  );
}
