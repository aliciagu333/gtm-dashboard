// AI-44 re-test (BP-14): LinkedIn-derived data does not sneak in through the LinkedIn helper. The
// profile URL is used only to open a tab the founder asked for: it is stored only with a
// founder_entered or public_page_link origin (D101), a shortener (lnkd.in, which redirects to
// linkedin.com) or a non-profile LinkedIn path is never used, the URL is never a source, and the
// list builds without any network call.
import { describe, expect, it, afterEach, vi } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedLinkedIn, wsOf, T0, PROFILE } from "../support/linkedin";
import { profileUrlFor } from "@/lib/linkedin/profile-url";
import { linkedinToSend } from "@/lib/linkedin/list";

let db: Db | null = null;
afterEach(async () => {
  vi.unstubAllGlobals();
  await db?.close();
  db = null;
});

describe("AI-44 via the LinkedIn helper", () => {
  it("redirecting shorteners, search snippets and cached copies are never used as the profile URL", () => {
    for (const u of [
      "https://lnkd.in/dA1b2C3",
      "https://www.google.com/url?q=https://www.linkedin.com/in/dana-reyes/",
      "https://webcache.googleusercontent.com/search?q=cache:www.linkedin.com/in/dana-reyes",
      "https://www.linkedin.com/pub/dir/Dana/Reyes",
      "https://www.linkedin.com/in/dana-reyes/recent-activity/",
    ]) {
      expect({ u, url: profileUrlFor({ linkedinUrl: u, origin: "founder_entered" }) }).toEqual({ u, url: null });
    }
    expect(profileUrlFor({ linkedinUrl: PROFILE, origin: "founder_entered" })).toBe(PROFILE);
  });

  it("the database refuses a LinkedIn URL from any other origin and never as a source", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    await expect(db.query("update people set linkedin_url_origin = 'search_result' where id = $1", [s.personId])).rejects.toThrow();
    const ws = await wsOf(db);
    await expect(db.query("insert into sources (workspace_id, url, kind) values ($1, $2, 'web_page')", [ws, PROFILE])).rejects.toThrow();
  });

  it("building the list makes no network request", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    const fetchSpy = vi.fn(() => Promise.reject(new Error("no network in the LinkedIn helper")));
    vi.stubGlobal("fetch", fetchSpy);
    const items = await linkedinToSend(db, s.ws, { nowMs: T0 });
    expect(items).toHaveLength(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
