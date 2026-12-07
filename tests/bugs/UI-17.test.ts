// UI-17 (BP-07): an edited draft over the limit is saved as typed; the error shows and the edits
// are never thrown away (the action returns the submitted value for the controlled textarea).
import { describe, expect, it } from "vitest";
import { draftEditorState } from "@/lib/drafts/editor";

describe("UI-17 form fields don't reset", () => {
  it("over-limit text stays in the editor with the error", () => {
    const text = "word ".repeat(130).trim();
    const s = draftEditorState({ stepNo: 1, text, saved: { ok: false, message: "Over 80 words" } });
    expect(s.value).toBe(text);
    expect(s.error).toMatch(/80 words/);
  });
});
