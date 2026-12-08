// UI-01 (BP-09): a redirect() inside try/catch is swallowed (it throws NEXT_REDIRECT). A static
// export has no server redirects: navigate with router.push after the typed result, outside try.
// The lint bans redirect( inside a try block. The e2e (bp-09-approve.spec.ts) proves the focus
// moves to the next card with no error and exactly one approval row.
import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";
import { ROOT } from "../support/helpers";

const bad = `import { redirect } from "next/navigation";
export async function onApprove(run: () => Promise<void>) {
  try {
    await run();
    redirect("/");
  } catch {
    return "Approval failed";
  }
}
`;
const good = `export async function onApprove(run: () => Promise<{ ok: boolean }>, push: (p: string) => void) {
  const r = await run();
  if (r.ok) push("/");
}
`;

describe("UI-01 redirect inside try is a lint error", () => {
  it("flags redirect( in a try block and allows router.push after the result", async () => {
    const eslint = new ESLint({ cwd: ROOT });
    const [b] = await eslint.lintText(bad, { filePath: `${ROOT}/src/components/approval/approve-button.tsx` });
    expect(b.messages.some((m) => /redirect/i.test(m.message))).toBe(true);
    const [g] = await eslint.lintText(good, { filePath: `${ROOT}/src/components/approval/approve-button.tsx` });
    expect(g.messages.filter((m) => /redirect/i.test(m.message))).toEqual([]);
  });
});
