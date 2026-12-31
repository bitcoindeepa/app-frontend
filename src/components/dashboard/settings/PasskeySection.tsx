"use client";

import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { List, ListRow, Section } from "@/components/ui/section";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import {
  useAddPasskey,
  usePasskeyStatus,
  useRemovePasskey,
  useSetAskOnOpen,
} from "@/hooks/query/usePasskey";
import { useAskOnOpen } from "@/hooks/useAppLock";
import { passkeyCancelled, passkeyErrorMessage } from "@/lib/passkey";
import { haptic, usePlatform } from "@/platform";
import { Icon } from "./icons";

/**
 * Passkey lock settings. Web/PWA: add, see and remove passkeys, and choose
 * whether the app asks for one when it opens in this browser (off by default;
 * sends and sale payments ask either way). Inside
 * Telegram passkeys can't run, so it points to Telegram's own passcode lock.
 */
export function PasskeySection() {
  const platform = usePlatform();
  const toast = useToast();
  const { data } = usePasskeyStatus();
  const add = useAddPasskey();
  const remove = useRemovePasskey();
  const setAskOnOpen = useSetAskOnOpen();
  const askOnOpen = useAskOnOpen();

  if (!data) return null;

  if (!data.available) {
    return (
      <Section title="App lock">
        <List>
          <ListRow
            icon={<Icon name="lock" className="text-ink2" />}
            title="Passkey lock"
            subtitle={
              data.enabled
                ? "On in the browser app. Inside Telegram, use Telegram's own passcode lock (Settings › Privacy and Security)."
                : "Passkeys work in the browser app. Inside Telegram, use Telegram's own passcode lock (Settings › Privacy and Security)."
            }
          />
        </List>
      </Section>
    );
  }

  const addPasskey = () => {
    haptic.impact("light");
    add.mutate(undefined, {
      onSuccess: () => {
        haptic.notify("success");
        toast({
          title: "Passkey added",
          description: data.enabled ? undefined : "We'll ask for it when you send or sell.",
        });
      },
      onError: (e) => {
        if (passkeyCancelled(e)) return;
        haptic.notify("error");
        toast({
          type: "error",
          title: "Couldn't add the passkey",
          description: passkeyErrorMessage(e),
        });
      },
    });
  };

  const toggleAskOnOpen = (on: boolean) => {
    setAskOnOpen.mutate(on, {
      onSuccess: () => {
        haptic.notify("success");
        toast({
          title: on ? "We'll ask when you open the app" : "We won't ask when you open the app",
          description: on ? undefined : "Sending and selling still need your passkey.",
        });
      },
      onError: (e) => {
        if (passkeyCancelled(e)) return;
        haptic.notify("error");
        toast({
          type: "error",
          title: "Couldn't change it",
          description: passkeyErrorMessage(e),
        });
      },
    });
  };

  const removePasskey = async (id: string, name: string, last: boolean) => {
    const confirmed = await platform.confirm({
      title: `Remove ${name}?`,
      message: last
        ? "It's your only passkey, so the app will stop asking for one."
        : "You won't be able to unlock with it anymore.",
      confirmText: "Remove",
      destructive: true,
    });
    if (!confirmed) return;
    remove.mutate(id, {
      onSuccess: () => {
        haptic.notify("success");
        toast({ title: "Passkey removed" });
      },
      onError: (e) => {
        haptic.notify("error");
        toast({ type: "error", title: "Couldn't remove it", description: passkeyErrorMessage(e) });
      },
    });
  };

  return (
    <Section title="App lock">
      <List>
        {data.passkeys.length === 0 ? (
          <ListRow
            icon={<Icon name="lock" className="text-ink2" />}
            title="Add a passkey"
            subtitle="Approves your sends and sales"
            after={
              <Button size="sm" loading={add.isPending} onClick={addPasskey}>
                Set up
              </Button>
            }
          />
        ) : (
          <>
            <ListRow
              icon={<Icon name="lock" className="text-ink2" />}
              title="Ask when opening the app"
              subtitle="Sending and selling always ask"
              after={
                <Switch
                  label="Ask for your passkey when opening the app"
                  checked={setAskOnOpen.isPending ? setAskOnOpen.variables : askOnOpen}
                  disabled={setAskOnOpen.isPending}
                  onCheckedChange={toggleAskOnOpen}
                />
              }
            />
            {data.passkeys.map((passkey) => (
              <ListRow
                key={passkey.id}
                icon={<Icon name="lock" className="text-ink2" />}
                title={passkey.name}
                subtitle={
                  passkey.last_used_at
                    ? `Last used ${format(new Date(passkey.last_used_at), "d MMM yyyy")}`
                    : `Added ${format(new Date(passkey.created_at), "d MMM yyyy")}`
                }
                after={
                  <button
                    type="button"
                    aria-label={`Remove ${passkey.name}`}
                    disabled={remove.isPending}
                    onClick={() =>
                      void removePasskey(passkey.id, passkey.name, data.passkeys.length === 1)
                    }
                    className="press hit text-loss flex size-9 items-center justify-center rounded-full border-0 bg-transparent disabled:opacity-40"
                  >
                    <Icon name="trash" />
                  </button>
                }
              />
            ))}
            <ListRow
              onClick={add.isPending ? undefined : addPasskey}
              icon={<Icon name="plus" className="text-link" />}
              title={<span className="text-link">Add another passkey</span>}
            />
          </>
        )}
      </List>
    </Section>
  );
}
