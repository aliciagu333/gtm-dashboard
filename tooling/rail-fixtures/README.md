# Rail fixtures (planted violations)

Each file here is a **deliberate violation** that a build rail must catch. The bug
and acceptance tests run the matching checker against the fixture and assert the
violation is reported (rail BR-1, BP-00a step 1). This folder is a locked test
directory (PreToolUse hook + CI hash manifest): it is never edited to make code
pass.

Nothing here is imported by product code; `tsconfig`, `eslint`, `stylelint`,
`vitest` and the site build all exclude this folder, so the planted violations do
not break normal checks — only the tests that point a checker at them do.

Secret-shaped fixtures (SEC-20, site key string) deliberately do **not** contain a
contiguous `sk-ant-…`/`AIza…` literal — committing one would trip the scanner on
the whole repo forever. Those tests reconstruct the string from parts into a temp
directory, scan it there, and assert it is caught.
