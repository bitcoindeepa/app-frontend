import { afterEach } from "vitest";
import { resetSharedCalls } from "@/lib/shared-call";

// A sign-in one test made must not answer the next one's
afterEach(() => {
  resetSharedCalls();
});
