# Public-signal fixtures (BP-03c, F-S2-11)

Page texts as web fetch returns them (plain text, D160), one per public-signal gatherer. The
search and fetch envelopes come from `tests/support/research.ts` (BP-03b, D158); the scripted QX
replies (quotes copied verbatim from these files) are in `tests/support/signals.ts`.

- news.txt: a press article about a funding round (signal news, kind press)
- job-post.txt: a job board posting (signal hiring, kind job_board)
- form-d.txt: an SEC Form D filing under /Archives (signal funding, kind filing; D161)
- changelog.txt: a company changelog entry (signal launch, kind web_page)
- docs.txt: a docs page about a new integration (signal docs, kind web_page)
- github-releases.txt: a public github.com releases page (signal github, kind github; D161)
- app-shell.txt: a JavaScript-only page (couldn't read: js_required)
