/**
 * Stand-ins for CeyPass's elements (jsdom has no constructable style sheets
 * or modal dialogs). Use in a screen test:
 *   vi.mock("@ceypass/sdk/browser", async () => (await import("@/test/ceypass")).ceypassModule());
 * They only record what our side does; CeyPass tests the elements themselves.
 */
import { vi } from "vitest";

export const openCeyPassDialog = vi.fn();

export function ceypassModule() {
  class CeyPassSignIn extends HTMLElement {
    open = openCeyPassDialog;
  }
  class CeyPassProfile extends HTMLElement {}
  if (!customElements.get("ceypass-sign-in")) {
    customElements.define("ceypass-sign-in", CeyPassSignIn);
    customElements.define("ceypass-profile", CeyPassProfile);
  }
  return { CeyPassSignIn, CeyPassProfile };
}
