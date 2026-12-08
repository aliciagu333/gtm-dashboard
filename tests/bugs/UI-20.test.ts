// UI-20 (home BP-33, re-scoped by D662): no server actions exist, so the origin check is replaced by
// a test that the app's sharing works from the *.pages.dev address and the Picker origin.
import { describe, expect, it } from "vitest";
import { pickerOrigins } from "@/lib/shared/picker";

describe("UI-20 works on the pages.dev address", () => {
  it("the Picker is configured for the site's own *.pages.dev origin and accepts messages only from docs.google.com", () => {
    const o = pickerOrigins("https://gtm-dashboard.pages.dev");
    expect(o.appOrigin).toBe("https://gtm-dashboard.pages.dev");
    expect(o.acceptMessagesFrom).toEqual(["https://docs.google.com"]);
  });
});
