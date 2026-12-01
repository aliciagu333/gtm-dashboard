/** @type {import('stylelint').Config} */
export default {
  extends: ["stylelint-config-standard"],
  rules: {
    // Fixed design rules (CLAUDE.md): no serif or italic type.
    "declaration-property-value-disallowed-list": {
      "font-style": ["italic", "oblique"],
    },
    "font-family-no-missing-generic-family-keyword": true,
  },
  ignoreFiles: ["node_modules/**", ".next/**", "out/**", "coverage/**", "tooling/rail-fixtures/**"],
};
