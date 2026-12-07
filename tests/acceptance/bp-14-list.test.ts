// BP-14 "LinkedIn to send" list (SCREENS_SPEC §3b) and its Needs-you cell (§1): person, message,
// "Copy message and open LinkedIn", "Mark sent", and the daily count against the limit.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedLinkedIn, T0, DAY_START, MESSAGE, PROFILE } from "../support/linkedin";
import { linkedinToSend, needsYouCell } from "@/lib/linkedin/list";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("LinkedIn to send", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "\"LinkedIn to send\" list (SCREENS_SPEC §3b) and its Needs-you cell: person, message, \"Copy message and open LinkedIn\", \"Mark sent\", daily count against the limit."
  it("lists due LinkedIn steps with the person, the approved message, the button label and the profile URL", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    const noUrl = await seedLinkedIn(db, { domain: "harbor.example.com", name: "Sam Ortiz", linkedinUrl: null });
    const items = await linkedinToSend(db, s.ws, { nowMs: T0 });
    const a = items.find((i: { stepId: string }) => i.stepId === s.liSteps[0])!;
    expect(a).toMatchObject({ personName: "Dana Reyes", message: MESSAGE, profileUrl: PROFILE, buttonLabel: "Copy message and open LinkedIn" });
    const b = items.find((i: { stepId: string }) => i.stepId === noUrl.liSteps[0])!;
    expect(b).toMatchObject({ personName: "Sam Ortiz", profileUrl: null, buttonLabel: "Copy message" });
  });

  // @spec: docs/spec/DATA_MODEL.md "**LinkedIn path:** approved → to_paste → pasted → marked_sent (human only)"
  it("shows approved, to_paste and pasted LinkedIn steps that are due; never email steps, future steps or marked_sent", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liSteps: 2 });
    const done = await seedLinkedIn(db, { domain: "done.example.com", liStatus: "marked_sent" });
    const items = await linkedinToSend(db, s.ws, { nowMs: T0 });
    const ids = items.map((i: { stepId: string }) => i.stepId);
    expect(ids).toContain(s.liSteps[0]);
    expect(ids).not.toContain(s.liSteps[1]); // due in 7 days
    expect(ids).not.toContain(done.liSteps[0]);
    for (const e of s.emailSteps) expect(ids).not.toContain(e);
  });

  // @spec: docs/design/SCREENS_SPEC.md "**LinkedIn to send.** Number: messages to paste. Status: \"You press Send\". Action: Open list (§3b)."
  it("the Needs-you cell: label, number to paste, 'You press Send', 'Open list', and the daily count against the limit", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    await seedLinkedIn(db, { domain: "harbor.example.com", name: "Sam Ortiz", liStatus: "to_paste" });
    const cell = await needsYouCell(db, s.ws, { nowMs: T0, dayStartMs: DAY_START });
    expect(cell).toMatchObject({ label: "LinkedIn to send", count: 2, status: "You press Send", action: "Open list", pastesToday: 0, cap: 15 });
  });

  // @spec: docs/design/SCREENS_SPEC.md "Needs you, which shows \"All clear\" when there is nothing in it"
  it("with nothing to paste the count is 0", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liStatus: "marked_sent" });
    expect((await needsYouCell(db, s.ws, { nowMs: T0, dayStartMs: DAY_START })).count).toBe(0);
  });
});
