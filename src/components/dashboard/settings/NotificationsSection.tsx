"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { List, ListRow, Section } from "@/components/ui/section";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/hooks/useSession";
import {
  disablePush,
  enablePush,
  preloadPushKey,
  pushEnv,
  refreshPush,
  sendTestPush,
  setPushCategory,
  usePush,
  type PushCategories,
} from "@/lib/push";
import { haptic, usePlatform } from "@/platform";
import { Icon } from "./icons";

const CATEGORY_ROWS: { key: keyof PushCategories; title: string; subtitle: string }[] = [
  {
    key: "money",
    title: "Buys and sales",
    subtitle: "When your sats arrive or a sale is paid out",
  },
  {
    key: "account",
    title: "Account",
    subtitle: "Identity verification and payout bank accounts",
  },
];

const STATUS_TEXT = {
  "ios-install": "Add Bitcoin Deepa to your Home Screen, then turn them on there",
  denied: "Blocked for this site. Allow notifications in your browser or phone settings",
} as const;

/**
 * Push notifications on this device (web / installed PWA, like CeyFi's): a
 * switch, the categories this device gets and a test. Hidden inside Telegram
 * (the bot messages there), where the browser can't do Web Push, and when the
 * server has push off.
 */
export function NotificationsSection() {
  const { kind } = usePlatform();
  const { user } = useSession();
  const toast = useToast();
  const push = usePush();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (kind !== "web") return;
    void refreshPush();
    // Ready before the tap (Safari only prompts inside the gesture)
    if (pushEnv() === "ok") preloadPushKey();
  }, [kind]);

  if (kind !== "web" || !push.ready) return null;
  if (push.status === "unsupported" || push.status === "server-off") return null;

  const on = push.status === "on";
  const blocked = push.status === "ios-install" || push.status === "denied";

  const toggle = async (next: boolean) => {
    if (!user || busy) return;
    setBusy(true);
    try {
      if (!next) {
        await disablePush();
        return;
      }
      const result = await enablePush(user.id);
      if (result === "on") {
        haptic.notify("success");
        toast({ title: "Notifications on", description: "We'll tell you when your sats arrive." });
      } else if (result === "denied") {
        haptic.notify("error");
        toast({
          type: "error",
          title: "Notifications are blocked",
          description: STATUS_TEXT.denied,
        });
      }
    } catch {
      haptic.notify("error");
      toast({
        type: "error",
        title: "Couldn't turn on notifications",
        description: "Check your connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const setCategory = (key: keyof PushCategories, value: boolean) => {
    setPushCategory({ [key]: value } as Partial<PushCategories>).catch(() => {
      haptic.notify("error");
      toast({ type: "error", title: "Couldn't save that", description: "Try again." });
    });
  };

  const test = async () => {
    haptic.impact("light");
    try {
      const delivered = await sendTestPush();
      toast(
        delivered
          ? { title: "Test sent", description: "It should arrive in a moment." }
          : {
              type: "error",
              title: "Couldn't reach this device",
              description: "Turn notifications off and on again.",
            }
      );
    } catch {
      toast({
        type: "error",
        title: "Couldn't send a test",
        description: "Wait a few seconds and try again.",
      });
    }
  };

  return (
    <Section title="Notifications">
      <List>
        <ListRow
          icon={<Icon name="bell" className="text-ink2" />}
          title="Push notifications"
          subtitle={
            blocked
              ? STATUS_TEXT[push.status as keyof typeof STATUS_TEXT]
              : on
                ? "On for this device"
                : "Get told when your sats arrive"
          }
          after={
            blocked ? null : (
              <Switch
                label="Push notifications"
                checked={on}
                disabled={busy}
                onCheckedChange={(next) => void toggle(next)}
              />
            )
          }
        />
        {on &&
          CATEGORY_ROWS.map((row) => (
            <ListRow
              key={row.key}
              title={row.title}
              subtitle={row.subtitle}
              after={
                <Switch
                  label={row.title}
                  checked={push.categories?.[row.key] ?? true}
                  onCheckedChange={(value) => setCategory(row.key, value)}
                />
              }
            />
          ))}
        {on && (
          <ListRow
            title="Send a test"
            subtitle="Check that notifications reach this device"
            after={
              <Button size="sm" variant="inverse" onClick={() => void test()}>
                Send
              </Button>
            }
          />
        )}
      </List>
    </Section>
  );
}
