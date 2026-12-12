"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useKycInitiate } from "@/hooks/query/useKyc";
import { haptic } from "@/platform";
import { PushHeader } from "@/components/ui/back-button";
import { List, ListRow, SectionLabel } from "@/components/ui/section";
import { Icon } from "@/components/dashboard/settings/icons";
import { useConnectCeyPass } from "@/hooks/query/useCeyPass";
import { FetchyError } from "@/lib/fetchy";
import { ceyPassConnectMessage } from "@/lib/auth";
import { useToast } from "@/components/ui/toast";

/** What verifying takes: their name and address are read off the ID */
const CHECKLIST: { icon: React.ReactNode; title: string; sub: string }[] = [
  {
    icon: <Icon name="user" className="text-link" />,
    title: "Your NIC, driving licence or passport",
    sub: "A photo of the front and back",
  },
  {
    icon: <Icon name="eye" className="text-link" />,
    title: "A quick selfie",
    sub: "Good light, no hats or sunglasses",
  },
  {
    icon: <Icon name="clock" className="text-link" />,
    title: "About 2 minutes",
    sub: "Your name and address are read from your ID",
  },
];

/** CeyPass brings them back here to start verification again */
const RETURN_TO = "/verification/details";

/** Didit sends them back here (with ?kyc=done) once they finish */
const KYC_RETURN_TO = "/verification";

export default function VerificationDetailsPage() {
  const router = useRouter();
  const kycInitiate = useKycInitiate();
  const connect = useConnectCeyPass();
  const toast = useToast();

  // Back from CeyPass (confirming their email): ?ceypass=connected or
  // ?ceypass_error=<code>, shown once and taken off the URL
  const handledReturn = useRef(false);
  useEffect(() => {
    if (handledReturn.current) return;
    handledReturn.current = true;
    const url = new URL(window.location.href);
    const connected = url.searchParams.get("ceypass") === "connected";
    const failure = url.searchParams.get("ceypass_error");
    if (!connected && failure === null) return;
    url.searchParams.delete("ceypass");
    url.searchParams.delete("ceypass_error");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    if (connected) {
      haptic.notify("success");
      toast({
        type: "success",
        title: "Email confirmed",
        description: "Now start your verification.",
      });
    } else if (failure !== "cancelled") {
      haptic.notify("error");
      toast({
        type: "error",
        title: "Couldn't confirm your email",
        description: ceyPassConnectMessage(failure!),
      });
    }
  }, [toast]);

  // Verification runs on CeyPass, so they confirm their email there first;
  // a member who connected before verification moved there allows it there
  const initiateCode = kycInitiate.error instanceof FetchyError ? kycInitiate.error.code : null;
  const needsConsent = initiateCode === "ceypass_consent_required";
  const needsEmail = initiateCode === "ceypass_required" || needsConsent;

  const onConfirmEmail = () => {
    if (connect.isPending || connect.isSuccess) return;
    haptic.impact("medium");
    connect.mutate(RETURN_TO, {
      onError: (e) => {
        // A locked web app shows the passkey lock; they tap again once unlocked
        if (e instanceof FetchyError && e.code === "passkey_required") return;
        haptic.notify("error");
        toast({
          type: "error",
          title: "Couldn't confirm your email",
          description: ceyPassConnectMessage(e instanceof FetchyError ? (e.code ?? "") : ""),
        });
      },
    });
  };

  const error = needsEmail
    ? null
    : kycInitiate.error instanceof Error
      ? kycInitiate.error.message
      : null;

  // No form: CeyPass reads the name and address off their ID
  const onStart = () => {
    haptic.impact("medium");
    kycInitiate.mutate(
      { returnTo: KYC_RETURN_TO },
      {
        onSuccess: (result) => {
          if (result.url) window.location.href = result.url;
        },
        onError: () => haptic.notify("error"),
      }
    );
  };

  const submitting = kycInitiate.isPending;

  return (
    <div className="bg-background min-h-app flex w-full flex-col">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-4 pt-3">
        <PushHeader title="Verify your identity" onBack={() => router.push("/verification")} />
        <div className="flex flex-col gap-2">
          <SectionLabel as="h2">What you&apos;ll need</SectionLabel>
          <List className="stagger">
            {CHECKLIST.map((item) => (
              <ListRow key={item.title} icon={item.icon} title={item.title} subtitle={item.sub} />
            ))}
          </List>
          <p className="text-ink3 px-1 text-[12px] leading-4">
            You&apos;ll verify on CeyPass. Your verified ID then works across Ceylon Cash apps.
          </p>
        </div>

        <div className="flex flex-1 flex-col gap-3">
          {needsEmail && (
            <div
              role="alert"
              className="bg-card shadow-card flex flex-col gap-3 rounded-xl px-4 py-3"
            >
              <div>
                <p className="text-ink text-[15px] leading-5 font-bold">
                  {needsConsent ? "Allow identity verification" : "Confirm your email first"}
                </p>
                <p className="text-ink2 mt-1 text-[13px] leading-4.5">
                  {needsConsent
                    ? "Allow Bitcoin Deepa to see your verified ID, then come back to verify."
                    : "We'll send a code to your email. You only do this once, and your verified ID then works across Ceylon Cash apps."}
                </p>
              </div>
              <Button
                type="button"
                onClick={onConfirmEmail}
                loading={connect.isPending || connect.isSuccess}
              >
                Continue
              </Button>
              <p className="text-ink3 text-center text-[12px] leading-4">
                You&apos;ll continue on CeyPass, the secure sign-in for Ceylon Cash.
              </p>
            </div>
          )}

          {error && (
            <div role="alert" className="bg-loss-bg rounded-xl px-4 py-3">
              <p className="text-loss text-[13px] leading-4 font-bold">Verification error</p>
              <p className="text-ink2 mt-1 text-[13px] leading-4.5">{error}</p>
            </div>
          )}

          <div className="bg-background sticky bottom-0 mt-auto flex flex-col gap-2 pt-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
            <Button onClick={onStart} loading={submitting} disabled={submitting}>
              Start verification
            </Button>
            <p className="text-ink3 flex items-center justify-center gap-1.5 text-center text-[12px]">
              <Icon name="lock" className="text-success size-3.5" />
              Your data is encrypted and never shared
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
