// EM-25 re-test for BP-26: Outlook mail access goes through one adapter with a fixed scope list
// (Mail.Send, Mail.Read); no Mail.ReadWrite, drafts or settings anywhere; only the Outlook adapter
// calls Graph and only the Microsoft sign-in module talks to login.microsoftonline.com.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { OUTLOOK_SCOPES } from "@/lib/auth/microsoft";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((e) => {
    const p = path.join(dir, e);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|mjs|js)$/.exec(p) ? [p] : [];
  });
}
const SRC = files(path.join(ROOT, "src"));
const rel = (p: string) => path.relative(ROOT, p).split(path.sep).join("/");

describe("EM-25 (BP-26): Outlook scopes and the single adapter", () => {
  it("the scope list is exactly Mail.Send and Mail.Read", () => {
    expect([...OUTLOOK_SCOPES].sort()).toEqual(["Mail.Read", "Mail.Send"]);
  });

  it("no source file asks for Mail.ReadWrite, MailboxSettings, Mail.Send.Shared or a drafts endpoint", () => {
    const hits = SRC.filter((f) => /Mail\.ReadWrite|MailboxSettings|Mail\.Send\.Shared|Mail\.Read\.Shared|\/mailFolders\/drafts|\bcreateReply(All)?\b|\bcreateForward\b/.exec(readFileSync(f, "utf8"))).map(rel);
    expect(hits).toEqual([]);
  });

  it("only src/lib/mail/outlook.ts names graph.microsoft.com, and only src/lib/auth/microsoft.ts names login.microsoftonline.com", () => {
    // D596 (D140 test fix): the CSP list in security-headers.ts must name both hosts (D591, the
    // bp-26-csp and SEC-50 tests), so it is excluded for Graph exactly as it already is for sign-in.
    const graph = SRC.filter((f) => readFileSync(f, "utf8").includes("graph.microsoft.com")).map(rel).filter((f) => f !== "src/lib/app/security-headers.ts");
    expect(graph).toEqual(["src/lib/mail/outlook.ts"]);
    const login = SRC.filter((f) => readFileSync(f, "utf8").includes("login.microsoftonline.com")).map(rel).filter((f) => f !== "src/lib/app/security-headers.ts");
    expect(login).toEqual(["src/lib/auth/microsoft.ts"]);
  });
});
