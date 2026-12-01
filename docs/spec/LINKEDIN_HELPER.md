# LinkedIn helper: "Copy and open" and optional assisted paste
> Purpose: the safest, simplest way to put an approved LinkedIn message in front of the founder, who then presses Send · Load: warm · Updated: 2026-12-01 · Serves: D83 · Decision: D100

## Recommendation
1. **Default (a): a plain web flow.** One click copies the approved text and opens the person's public profile (`linkedin.com/in/{slug}/`) in a new tab. The founder clicks Message, pastes and presses Send. No extension, no LinkedIn code, no LinkedIn data read.
2. **Optional (b): our own small Manifest V3 extension.**
   - Permissions: `activeTab`, `scripting`, `storage`; no host permissions, no `web_accessible_resources`, no injected UI.
   - It inserts text only into the message box the founder has already focused, after their click or shortcut.
   - It never clicks a LinkedIn control.
3. **Not Claude in Chrome or another browser agent for the product path.** It reads the page, its actions aren't deterministic, it needs a paid plan, and nobody can audit that it never presses Send. Using it for dogfooding is fine.
4. **No desktop helper.** It is the most work, needs OS permissions, and is no safer than the clipboard.
5. **"Founder presses Send" is enforced in code.**
   - The code has no Send selector and sends no keyboard or Enter events. Trailing newlines are stripped.
   - A CI test fails if any of these appear.
   - The founder then clicks "I sent it". Assisted paste saves about two actions, so it stays optional and off by default (L).

## Comparison
| | A. Deep link + clipboard | B. Own MV3 extension (fills the focused box) | C. Browser agent | D. Desktop helper |
|---|---|---|---|---|
| LinkedIn rules | Normal human use | Software running on LinkedIn pages falls under the prohibited-software and automation rules (C1–C3); a human still sends | Same, and the agent reads and acts on the page | Synthetic OS input is still "automated methods" (judgment) |
| Detection surface | None | The extension-ID probe needs exposed resources, and we expose none (C6, C7); a DOM scan for injected elements exists (C8), so inject nothing | Unknown | Same behaviour as B |
| Observed restrictions | n/a | No verified case of a restriction citing an extension (C9, vendor) | None documented | None documented |
| Deep link | `/in/{slug}/` | Same | Agent navigates | Same |
| Build effort | ~0.5 day (L) | ~2–3 days + store review (L) | Not reproducible for open source | 1–2 weeks (L) |
| DOM-change risk | None | Low (no selectors; targets the active element) | Medium | Low–medium |
| Send verifiable? | Yes | Yes (code audit + CI) | No | Partly |
| Reads LinkedIn data? | No | No | Yes | No |

## Claims
| C# | Claim | Source | Date | Tier | Conf |
|---|---|---|---|---|---|
| C1 | The User Agreement bans "unauthorized automated methods to … send or redirect messages" | LinkedIn UA via ConductAtlas https://conductatlas.com/platform/linkedin/linkedin-user-agreement/provision/CA-P-023526/prohibition-on-bots-or-inauthentic-automated-engagement/ | Doc 2025-11-03; captured 2026-04-19 | T1 via T3 | High (agrees with AG16) |
| C2 | LinkedIn does not permit third-party extensions that automate activity; accounts risk restriction | https://www.linkedin.com/help/linkedin/answer/a1341387 (via AG16) | 2026-12-01 | T1 | Med (not re-verified) |
| C3 | LinkedIn defines automated comments as made with an extension, script or tool, and may restrict members | https://news.linkedin.com/2026/authentic-content-and-conversations | 2026-03-13 | T1 | Med (comments; messages inferred) |
| C4 | LinkedIn probes ~6,200 extension IDs and fingerprints devices | https://www.tomshardware.com/software/browsers/linkedin-scans-visitors-browsers-for-over-6000-chrome-extensions-and-collects-device-data ; https://thenextweb.com/news/linkedin-browsergate-extension-scanning-privacy-fingerprint | 2026-04 | T2 | High |
| C5 | LinkedIn's stated purpose: finding extensions that scrape without consent | Tom's Hardware | 2026-04-04 | T2 | Med |
| C6 | By default no extension resources are web-accessible, which prevents fingerprinting | https://developer.chrome.com/docs/extensions/reference/manifest/web-accessible-resources | 2026-12-01 | T1 | High (with C7) |
| C7 | Extensions exposing no file can't be found by the probe | https://lagrowthmachine.com/linkedin-chrome-extension-detection/ | 2026-11-13 | T3 vendor | High with C6 |
| C8 | The scan also searches the DOM for injected elements (Chrome only) | https://dev.to/luckypipewrench/linkedin-scanned-6222-browser-extensions-your-ai-agents-browser-is-next-4h17 | 2026-04-05 | T3 | Med |
| C9 | LinkedIn's sworn statement says its models don't consider specific extensions; no verified restriction case found | LGM | 2026-02 / 2026-11 | T3 | Med |
| C10 | Clipboard write needs a secure context and a user gesture | https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_API | 2026-11-27 | T1 | High |
| C11 | The Web Store bans sending messages without the user confirming content and recipients | https://developer.chrome.com/docs/webstore/program-policies/spam-and-abuse | 2022-11-01 | T1 | High* |
| C12 | An extension needs a narrow single purpose | https://developer.chrome.com/docs/webstore/program-policies/quality-guidelines | 2024-07-10 | T1 | High* |
| C13 | `execCommand('insertText')` keeps undo but is deprecated | https://developer.mozilla.org/en-US/docs/Web/API/Document/execCommand | 2026-08-21 | T1 | High* |
| C14 | The profile Message control changed from a link to a button; a compose URL needs an internal URN | https://github.com/stickerdaniel/linkedin-mcp-server/pull/383 | undated | T3 | Low–Med |
| C15 | There is no public messaging deep link; `/in/{username}/` is the stable pattern | https://u2l.ai/blog/how-to-create-linkedin-deep-link | 2026-11-28 | T4 | Med |
| C16 | Claude in Chrome can require per-action approval and domain limits; it needs a paid plan | https://claude.com/blog/claude-in-chrome-generally-available | 2026-08-26 | T1 | Med |
| C17 | Practitioner advice: keep a human on every send | https://tygartmedia.com/claude-in-chrome-linkedin-automation/ | 2026-11-25 | T4 | Low |
| C18 | Restriction-rate figures come from vendors and are unverified | cleverly.co (AG16) | 2026-05 | T4 | Low |

## Flows
### (a) Default: "Copy message and open LinkedIn"
1. The Owner has approved the account (D84). The card shows **Copy message and open LinkedIn**.
2. In one click handler, call `navigator.clipboard.writeText(text)` first (opening the tab first takes focus and makes the write fail), then `window.open(profileUrl,'_blank','noopener')`. Test in Chrome, Safari and Firefox. If the write fails, show the text in a selectable box with a Copy button.
3. A live region announces: "Message copied. LinkedIn opened in a new tab. Click Message, paste, then press Send."
4. The card switches to **Mark sent** / **Not sent** (one label everywhere, UI_COPY), and one click logs the result.
5. With no profile URL, the button becomes **Copy message**.

### (b) Optional assisted paste (own extension)
1. It is off by default. Turning it on shows the risk notice and a tick box. The choice is stored per user.
2. The founder clicks Copy and open, then clicks Message on LinkedIn themselves.
3. The founder presses the shortcut (for example Alt+Shift+V) or the toolbar icon.
   - Permissions: `activeTab`, `scripting`, `storage`.
   - No host permissions, no web-accessible resources, no injected UI.
4. The script checks three things:
   - the focused element is editable
   - the host is `www.linkedin.com`
   - the daily cap has room

   It then strips trailing newlines and inserts the text. It never reads the field or the page.
5. The extension reports "pasted, method=extension". The founder reviews, presses Send, then clicks **I sent it**.
6. If a check fails, nothing is inserted and a badge says "Click into the message box first".
7. Out of scope: auto-clicking Message.

### Keeping "founder presses Send" verifiable
- A CI test fails on send-button selectors, keyboard event dispatch, `form.submit`, `Enter` or `.click()`.
- The extension stays under about 150 lines (L) and is published with its source and a build hash.
- The log records the insertion and the founder's "I sent it" click. The product never observes the send.

### Log (no LinkedIn data)
- **Log:** time, internal IDs, approved-message hash, action (copied / opened / pasted / marked sent / skipped), method, extension version, daily counter, and consent version and time.
- **Never log:** page content, profile fields, URNs, thread IDs, read receipts, replies or screenshots.

### Daily cap (L)
- Default 15 assisted pastes a day, editable from 0 to 30.
- It keeps the pace human, stays under the send ceiling and limits damage if the account is restricted.
- No official LinkedIn limit was found.
- The cap counts pastes only. Revisit after beta. A reported restriction pauses the helper and asks for a report.

## Risk notice copy
**Turn on assisted paste?**
This puts your approved message into the LinkedIn message box you have open. You still read it and press Send yourself.
LinkedIn's rules ban automated activity and some browser extensions, and LinkedIn checks browsers for extensions. Using this helper could get your LinkedIn account restricted, and we can't prevent that.
It never sends, connects or reads your LinkedIn pages. It's limited to {cap} pastes a day, and "Copy and open" always works without it.
☐ I understand the risk to my LinkedIn account. [Turn on] [Keep it off]
Each paste shows the reminder: "Pasted. Check it, then press Send yourself."

## Open questions
1. **Profile URL storage:** allowed only if the founder supplies it or it comes from a non-LinkedIn public source, and never fetched from LinkedIn. Alicia to decide.
2. **Professional Community Policies:** couldn't be fetched (robots.txt). Quote them manually before launch.
3. **User Agreement:** check the section number and the full plug-in clause against the live page.
4. **Detection:** test with the public BrowserGate scanner before beta.
5. **Enter to send:** if the founder has it on, test whether an inserted line break sends. If it does, use single-paragraph messages or a safe line-break method.
6. **Safari and Firefox:** the extension is Chrome-only for v1. The clipboard flow works everywhere.
7. **Beta kill switch:** 2 or more founder-reported restrictions turn the helper off for everyone (L).

## Decisions (D100/D101)
- This replaces D83's "browser agent pastes" with our own small extension; the founder clicks Message and Send. Copy and open is the default.
- **Connect steps** use copy-and-open too: the founder clicks Connect and pastes the note.
- `canCopy(item)` (GC-J2) runs at render and on click, so suppressed, stopped or paused items never appear.
- **Profile URL:** stored only if the founder entered it or it is linked from the company's own site (D101).
