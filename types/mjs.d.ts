// The rail checkers in tooling/ are plain Node ESM (.mjs). Tests import them for
// their behaviour, not their types; this ambient declaration lets strict TS resolve
// the imports (as `any`) without a declaration file per checker.
declare module "*.mjs";
