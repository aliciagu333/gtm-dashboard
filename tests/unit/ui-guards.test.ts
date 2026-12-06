import { describe, expect, it } from "vitest";
import {
  scanStyle,
  scanUnwired,
  scanRenderNondeterminism,
  scanHydrationSuppress,
  scanDynamicEnv,
  scanNext16,
  scanNestedInteractive,
  scanBrittleLocators,
} from "../../tooling/checks/ui-guards.mjs";

// The static guards behind several BP-02 bug rows. Each must flag a planted bad
// pattern (fails until the guard exists) and pass clean input.
describe("UI static guards", () => {
  it("scanStyle flags raw hex, italic, serif and a left border > 1px (no-hex / no-italic / no-serif)", () => {
    expect(scanStyle(".a{color:#ff0000}").ok).toBe(false);
    expect(scanStyle(".a{font-style:italic}").ok).toBe(false);
    expect(scanStyle(".a{font-family:Georgia, serif}").ok).toBe(false);
    expect(scanStyle(".a{border-left:3px solid var(--line)}").ok).toBe(false);
    // tokens-only, no italic, sans fallback, 1px border: clean
    expect(scanStyle(".a{color:var(--ink);font-family:var(--font-sans);border-left:1px solid var(--line)}").ok).toBe(true);
    expect(scanStyle(".a{font-family:ui-sans-serif, system-ui}").ok).toBe(true);
  });

  it("scanUnwired flags href='#', an empty handler and a console.log handler (UI-38)", () => {
    expect(scanUnwired('<a href="#">x</a>').ok).toBe(false);
    expect(scanUnwired("<button onClick={() => {}}>x</button>").ok).toBe(false);
    expect(scanUnwired("<button onClick={() => console.log(1)}>x</button>").ok).toBe(false);
    expect(scanUnwired('<a href="/data">x</a>').ok).toBe(true);
  });

  it("scanRenderNondeterminism flags Math.random, time and browser-only reads (UI-36)", () => {
    expect(scanRenderNondeterminism("const id = Math.random()").ok).toBe(false);
    expect(scanRenderNondeterminism("const t = Date.now()").ok).toBe(false);
    expect(scanRenderNondeterminism("const x = localStorage.getItem('k')").ok).toBe(false);
    expect(scanRenderNondeterminism("if (typeof window !== 'undefined') {}").ok).toBe(false);
    expect(scanRenderNondeterminism("const id = useId()").ok).toBe(true);
  });

  it("scanHydrationSuppress flags suppressHydrationWarning off <html>/<body> (UI-37)", () => {
    expect(scanHydrationSuppress("<div suppressHydrationWarning>x</div>").ok).toBe(false);
    expect(scanHydrationSuppress("<body suppressHydrationWarning>x</body>").ok).toBe(true);
    expect(scanHydrationSuppress("<main>x</main>").ok).toBe(true);
  });

  it("scanDynamicEnv flags process.env[name] bracket access (UI-22)", () => {
    expect(scanDynamicEnv("const v = process.env[name]").ok).toBe(false);
    expect(scanDynamicEnv("const v = process.env.NEXT_PUBLIC_APP_ENV").ok).toBe(true);
  });

  it("scanNext16 flags pre-Next-16 sync params/cookies (UI-31)", () => {
    expect(scanNext16("const c = cookies()").ok).toBe(false);
    expect(scanNext16("function Page({ params }) { return params.id }").ok).toBe(false);
    expect(scanNext16("const c = await cookies()").ok).toBe(true);
    expect(scanNext16("async function Page({ params }) { const { id } = await params }").ok).toBe(true);
  });

  it("scanNestedInteractive flags a button inside a button and an a inside an a (UI-34)", () => {
    expect(scanNestedInteractive("<button>x<button>y</button></button>").ok).toBe(false);
    expect(scanNestedInteractive('<a href="/a">x<a href="/b">y</a></a>').ok).toBe(false);
    expect(scanNestedInteractive('<article>x<button>y</button><a href="/z">z</a></article>').ok).toBe(true);
  });

  it("scanBrittleLocators flags waitForTimeout and CSS-class locators in e2e (UI-81)", () => {
    expect(scanBrittleLocators("await page.waitForTimeout(2000)").ok).toBe(false);
    expect(scanBrittleLocators("page.locator('.btn')").ok).toBe(false);
    expect(scanBrittleLocators("page.getByRole('button', { name: 'Approve' })").ok).toBe(true);
  });
});
