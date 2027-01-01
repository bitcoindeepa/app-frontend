import type { CeyPassProfile, CeyPassSignIn } from "@ceypass/sdk/browser";
import type { DetailedHTMLProps, HTMLAttributes } from "react";

/** What a login answered: `/code` a boolean; from CeyPass's small window, the address's "1" */
export interface CeyPassSignedIn {
  new_member?: boolean | string;
}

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
        "onceypass-signed-in": (event: CustomEvent<CeyPassSignedIn>) => void;
      };
      "ceypass-profile": CeyPassElement<CeyPassProfile> & {
        "ceypass-url"?: string;
        "onceypass-signed-out": () => void;
      };
    }
  }
}
