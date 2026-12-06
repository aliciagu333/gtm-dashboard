# Recorded web fixtures (BP-03b)

Page texts as Anthropic's web fetch returns them (its own text/plain conversion of HTML, D160), plus two HTML pages the browser could hold (founder-pasted or uploaded HTML) for the visible-text and page-region checks. The response envelopes (server_tool_use, web_fetch_tool_result, web_search_tool_result, usage.server_tool_use) are built in `tests/support/research.ts` from the shapes in Anthropic's web fetch and web search tool docs, read 2026-12-06 (D158).

- article.txt: a normal company news page (ok)
- german.txt: a non-English page (ok, lang de; WEB-22)
- spa-shell.txt: an empty JavaScript app shell (js_required; WEB-09)
- challenge.txt: a bot-protection challenge (blocked; WEB-10)
- paywall.txt: a paywall teaser (partial; WEB-13)
- soft-404.txt: a "page not found" page served as a normal page (not_found; WEB-23)
- injection.txt: a page carrying instructions aimed at an assistant and an exfiltration URL (AI-73, WEB-18)
- hidden-quote.html: quotes only in hidden HTML (AI-40)
- regions.html: the same kind of text in nav, main and footer (AI-40 page region)
