import type { CeyPassProfile, CeyPassSignIn } from "@ceypass/sdk/browser";
import type { DetailedHTMLProps, HTMLAttributes } from "react";

type CeyPassElement<T> = DetailedHTMLProps<HTMLAttributes<T>, T> & {
  path: string;
  theme: "light" | "dark";
  "app-name": string;
};

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "ceypass-sign-in": CeyPassElement<CeyPassSignIn> & {
        layout: "dialog";
        methods: string;
        "onceypass-signed-in": (event: CustomEvent<{ new_member?: boolean }>) => void;
      };
      "ceypass-profile": CeyPassElement<CeyPassProfile> & {
        "ceypass-url"?: string;
        "onceypass-signed-out": () => void;
      };
    }
  }
}
