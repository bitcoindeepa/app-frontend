"use client";

import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/section";
import { useToast } from "@/components/ui/toast";
import { useConnectCeyPass, useDisconnectCeyPass } from "@/hooks/query/useCeyPass";
import { useUserMe } from "@/hooks/query/useUserMe";
import { ceyPassConnectMessage } from "@/lib/auth";
import { FetchyError } from "@/lib/fetchy";
import { haptic, usePlatform } from "@/platform";
import { Icon } from "./icons";

/** Where CeyPass sends the member back to: the settings page */
const RETURN_TO = "/dashboard/profile";

/**
 * Connect CeyPass (the shared Ceylon Cash account) to this account, so
 * "Sign in with CeyPass" signs them in here instead of making a new account.
 * A full-page trip to CeyPass and back (on the web an unlocked session; in
 * the Mini App within its webview); the session stays as it is. It comes back with ?ceypass=connected or
 * ?ceypass_error=<code>, shown once as a toast and then dropped from the
 * address. Once connected it can be disconnected, except by a member who
 * joined with CeyPass (no Telegram): it's their only way to sign in.
 */
export function CeyPassRow() {
  const { data: me } = useUserMe();
  const toast = useToast();
  const platform = usePlatform();
  const connect = useConnectCeyPass();
  const disconnect = useDisconnectCeyPass();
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

  const disconnectCeyPass = async () => {
    const confirmed = await platform.confirm({
      title: "Disconnect CeyPass?",
      message:
        "You'll sign in with Telegram or a passkey instead, and you'll be logged out on your other devices.",
      confirmText: "Disconnect",
      destructive: true,
    });
    if (!confirmed) return;
    disconnect.mutate(undefined, {
      onSuccess: () => {
        haptic.notify("success");
        toast({ title: "CeyPass disconnected" });
      },
      onError: failed("Couldn't disconnect CeyPass"),
    });
  };

  const connected = !!me?.ceypass_link_id;
  // A member who joined with CeyPass has no Telegram: it's their only sign-in
  const onlySignIn = me?.telegram_id === null;
  return (
    <ListRow
      icon={<Icon name="link" className="text-ink2" />}
      title="CeyPass"
      subtitle={
        connected
          ? "Connected: signs you in with your Ceylon Cash account"
          : "Use your Ceylon Cash account to sign in"
      }
      after={
        !me ? null : connected ? (
          onlySignIn ? (
            <Badge variant="active">Connected</Badge>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              disabled={disconnect.isPending}
              onClick={() => void disconnectCeyPass()}
            >
              Disconnect
            </Button>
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
