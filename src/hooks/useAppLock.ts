"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { useSession } from "@/hooks/useSession";
import { usePasskeyStatus } from "@/hooks/query/usePasskey";
import { usePlatform } from "@/platform";
import {
  clearLaunchLock,
  getAppLockSnapshot,
  getJustLoggedInSnapshot,
  getPasskeyRequiredSnapshot,
  getServerAppLockSnapshot,
  getUnlockNeededSnapshot,
  lockApp,
  readAskOnOpen,
  RELOCK_AFTER_MS,
  subscribeAppLock,
  writeAskOnOpen,
} from "@/lib/app-lock";

/** This browser's "Ask when opening the app" (false on the server) */
export const useAskOnOpen = (): boolean =>
  useSyncExternalStore(subscribeAppLock, readAskOnOpen, () => false);

/**
 * Whether the dashboard is behind the passkey lock screen. Web/PWA only
 * (the Mini App can't use passkeys). With a passkey and the prompt on open
 * on (off by default): locked when the app locked itself (every launch, after
 * RELOCK_AFTER_MS in the background, or a 403 passkey_required) or the
 * backend says this session hasn't unlocked. With the prompt on open off:
 * only after a 403 passkey_required (sends and sale payments ask for their
 * own approval, so they never need the lock screen). Right after a login the
 * app behaves as with it off until it relocks (lib/app-lock.ts).
 */
export function useAppLock(): boolean {
  const { status } = useSession();
  const { kind } = usePlatform();
  const { data } = usePasskeyStatus();
  const lockedLocally = useSyncExternalStore(
    subscribeAppLock,
    getAppLockSnapshot,
    getServerAppLockSnapshot
  );
  const askOnOpen = useAskOnOpen();
  const unlockNeeded = useSyncExternalStore(subscribeAppLock, getUnlockNeededSnapshot, () => false);
  const justLoggedIn = useSyncExternalStore(subscribeAppLock, getJustLoggedInSnapshot, () => false);
  useEffect(() => {
    if (!data) return;
    // The last passkey was removed: nothing left to ask for
    if (!data.enabled && askOnOpen) writeAskOnOpen(false);
    // Prompt on open off: the launch lock doesn't apply
    if (!data.enabled || !askOnOpen) clearLaunchLock();
  }, [data, askOnOpen]);

  // Before GET /passkey answers, trust the setting (it needs a passkey), so
  // balances don't flash before the lock screen
  const enabled = kind === "web" && (data ? data.enabled && data.available : askOnOpen);

  // Ask the backend again when it says this session must unlock (a 403
  // passkey_required) or the app relocks after the background: the cached
  // status may be stale, e.g. a passkey added from another session while
  // this tab still thinks there's none, and then the lock would never show.
  const queryClient = useQueryClient();
  const required = useSyncExternalStore(subscribeAppLock, getPasskeyRequiredSnapshot, () => 0);
  const wasLocked = useRef(lockedLocally);
  const seenRequired = useRef(required);
  useEffect(() => {
    const relocked = lockedLocally && !wasLocked.current;
    if (relocked || required !== seenRequired.current) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.passkey });
    }
    wasLocked.current = lockedLocally;
    seenRequired.current = required;
  }, [lockedLocally, required, queryClient]);

  useEffect(() => {
    if (!enabled || !askOnOpen) return;
    let hiddenAt: number | null = null;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
      } else if (hiddenAt !== null && Date.now() - hiddenAt >= RELOCK_AFTER_MS) {
        lockApp();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [enabled, askOnOpen]);

  if (status !== "authenticated" || !enabled) return false;
  if (!askOnOpen || justLoggedIn) return unlockNeeded;
  // Before GET /passkey answers, the local state decides: locked on launch,
  // and not locked right after an unlock here (e.g. signing in with a
  // passkey), which would otherwise flash the lock and prompt again
  return lockedLocally || (!!data && !data.unlocked);
}
