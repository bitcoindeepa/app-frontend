"use client";

import { useEffect } from "react";
import { useSession } from "@/hooks/useSession";
import { usePlatform } from "@/platform";
import { dropPushLocally, refreshPush, syncPush } from "@/lib/push";

/**
 * Keeps this device's push subscription on the backend for the signed-in
 * member (web / installed PWA only): on sign-in and every start. Renders
 * nothing. Mounted once in the root providers.
 */
export function PushSync() {
  const { kind } = usePlatform();
  const { status, kind: sessionKind, user } = useSession();
  const userId = user?.id;

  useEffect(() => {
    if (kind !== "web") return;
    if (status === "authenticated" && sessionKind === "web" && userId) {
      void syncPush(userId);
    } else if (status === "unauthenticated") {
      // Signed out (a 401, or logged out from another device): this device
      // must not keep showing the member's notifications
      void dropPushLocally().then(refreshPush);
    }
  }, [kind, status, sessionKind, userId]);

  return null;
}
