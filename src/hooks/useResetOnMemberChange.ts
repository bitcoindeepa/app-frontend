"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getSessionSnapshot, subscribeSession } from "@/lib/auth";
import { clearCeyPassGate } from "@/lib/ceypass-gate";

/**
 * A session can end without a logout (expired, ended on another device) and
 * someone else sign in on the same page: drop what was loaded for the last
 * member before anything shows it. The same member signing in again keeps it.
 */
export function useResetOnMemberChange() {
  const queryClient = useQueryClient();
  useEffect(() => {
    let member = getSessionSnapshot().user?.id;
    return subscribeSession(() => {
      const next = getSessionSnapshot().user?.id;
      if (!next || next === member) return;
      if (member) {
        queryClient.clear();
        clearCeyPassGate();
      }
      member = next;
    });
  }, [queryClient]);
}
