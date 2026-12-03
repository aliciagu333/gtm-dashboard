/** @type {import('stylelint').Config} */
export default {
  extends: ["stylelint-config-standard"],
  rules: {
    // Fixed design rules (CLAUDE.md): no serif or italic type.
    "declaration-property-value-disallowed-list": {
      "font-style": ["italic", "oblique"],
    },
    "font-family-no-missing-generic-family-keyword": true,
    // Keep the prefix media syntax (max-width) the reflow rails assert (UI-73), rather than
    // the range-context syntax stylelint-config-standard prefers (D146).
    "media-feature-range-notation": "prefix",
  },
  ignoreFiles: ["node_modules/**", ".next/**", "out/**", "coverage/**", "tooling/rail-fixtures/**"],
};
