// EM-36 (BP-15): auto-replies are recognised by HEADERS only (Auto-Submitted≠no, X-Autoreply,
// X-Autorespond, X-Auto-Response-Suppress, Precedence auto_reply/bulk/list). A localized
// "Automatic reply" subject or an "out of office" text without those headers is a human reply
// (unknown → human, safe = stop; GC-C2, D108). Corpus: Gmail vacation, Outlook OOO in
// en/de/fr/ja, human "I'm out of office until…" (E1 set).
import { describe, expect, it } from "vitest";
import { isAutoReply } from "@/lib/mail/reply-check";
import { loadE1 } from "../support/replies";

describe("EM-36 header-first auto-reply classification", () => {
  it("every E1 auto-reply with headers is auto; every out-of-office text without headers is human", () => {
    const cases = loadE1().cases.filter((c) => c.tags.includes("auto_reply"));
    expect(cases.length).toBeGreaterThanOrEqual(15);
    for (const c of cases) {
      const v = isAutoReply({ from: c.from, subject: c.subject, ...c.headers });
      expect(v.auto, `${c.id} ${c.lang} ${c.subject}`).toBe(!c.human);
    }
  });

  it("covers Gmail vacation and Outlook OOO in en, de, fr and ja", () => {
    const withHeaders = loadE1().cases.filter((c) => c.tags.includes("auto_with_headers"));
    for (const lang of ["en", "de", "fr", "ja"]) expect(withHeaders.some((c) => c.lang === lang), lang).toBe(true);
    expect(withHeaders.some((c) => c.headers["auto-submitted"] === "auto-replied")).toBe(true);
    expect(withHeaders.some((c) => c.headers["x-auto-response-suppress"] === "All")).toBe(true);
  });

  it("a localized auto-reply subject alone, or Auto-Submitted: no, is human", () => {
    for (const subject of ["Automatic reply: Hello", "Abwesenheitsnotiz: Hello", "Réponse automatique : Hello", "自動応答: Hello", "Out of office"]) {
      expect(isAutoReply({ from: "dana@brightwell.example.com", subject }).auto, subject).toBe(false);
    }
    expect(isAutoReply({ from: "dana@brightwell.example.com", "auto-submitted": "no" }).auto).toBe(false);
    expect(isAutoReply({ from: "dana@brightwell.example.com" }).auto).toBe(false);
  });
});
