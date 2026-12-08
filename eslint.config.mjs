import tseslint from "typescript-eslint";
import noOnlyTests from "eslint-plugin-no-only-tests";

// Flat config. The BP-00a rails enforced here: ban Date.now()/new Date() outside
// src/lib/clock (CC-25), ban deprecated/outdated imports (CC-15), ban committed
// .only tests (CC-26). jsx-a11y and the control-inventory a11y rules activate at
// BP-02 with the first product UI.
export default [
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "coverage/**",
      ".stryker-tmp/**",
      "next-env.d.ts",
      "tooling/rail-fixtures/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true } },
    },
    plugins: { "no-only-tests": noOnlyTests },
    rules: {
      "no-only-tests/no-only-tests": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: "Use nowMs() from src/lib/clock (CC-25). Date.now() is banned outside the clock module.",
        },
        {
          selector: "NewExpression[callee.name='Date']",
          message: "Use now() from src/lib/clock (CC-25). new Date() is banned outside the clock module.",
        },
        {
          // UI-01 (BP-09): Next's redirect() throws to navigate; inside try its catch swallows it and
          // the screen can claim a failure (or success) the database did not make.
          selector: "TryStatement > BlockStatement.block CallExpression[callee.name='redirect']",
          message: "redirect() inside try is swallowed by its catch (UI-01). Check the typed result, then navigate (router.push) after it.",
        },
      ],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@supabase/auth-helpers-*", "@supabase/auth-helpers-nextjs", "@supabase/auth-helpers-react"],
              message: "Deprecated Supabase auth helpers (CC-15). This is a browser-first app; do not import them.",
            },
          ],
        },
      ],
    },
  },
  {
    // BP-14 SEC-39: the LinkedIn paste extension never builds HTML or runs strings as code.
    files: ["extension/**/*.{js,mjs}"],
    languageOptions: { ecmaVersion: "latest", sourceType: "module" },
    rules: {
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-restricted-properties": [
        "error",
        { property: "innerHTML", message: "SEC-39: no innerHTML in extension/**; insert literal text only." },
        { property: "outerHTML", message: "SEC-39: no outerHTML in extension/**." },
        { property: "insertAdjacentHTML", message: "SEC-39: no insertAdjacentHTML in extension/**." },
        { object: "document", property: "write", message: "SEC-39: no document.write in extension/**." },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "MemberExpression[property.name='innerHTML']", message: "SEC-39: no innerHTML in extension/**." },
        { selector: "NewExpression[callee.name='Function']", message: "SEC-39: no new Function in extension/**." },
      ],
    },
  },
  {
    // D144: the performance rung measures real elapsed wall-clock time, which is exactly
    // what the clock ban (CC-25) forbids elsewhere for determinism. Allow the raw clock in
    // the perf tests only; src/ and every other test stay under the determinism rule.
    files: ["tests/perf/**/*.{ts,tsx}"],
    rules: { "no-restricted-syntax": "off" },
  },
];
