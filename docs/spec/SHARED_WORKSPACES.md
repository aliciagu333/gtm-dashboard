# Shared workspaces: design record (BP-32 step 1 spike)
> Purpose: how a team shares one workspace at $0 with no server, and the evidence for gates (a)–(i) · Load: cold · Decision: D656 (design) · Builds on D650–D654

## Design
- **Folder.** A shared workspace is a Google Drive folder the app creates with the non-sensitive `drive.file` scope, requested only the first time someone uses sharing. Members open it through Google Picker (one restricted browser API key, used only by the sharing module; CSP adds exactly `https://apis.google.com` to script-src and `https://docs.google.com` to frame-src, SEC-50). Nothing else is added: no server, no database host, no paid sync service (R37).
- **Drive is the boundary.** Admins and Members are writers on the folder; Viewers are readers on one redacted view file only and never see the logs. `writersCanShare` is off. Invites use Drive's own share notification (`permissions.create sendNotificationEmail`), never Gmail send (D116). Removing someone deletes their Drive permissions at once.
- **Signed operation logs.** Each device appends signed operations (Ed25519 through the browser's Web Crypto, no library) to its own log file. Every device merges every log with the same rules (`src/lib/shared/merge.ts`): role certificates count only when signed by the Owner device key members pinned on joining (fingerprint shown to both); each op must come from a device a certificate lists for that user; strict schema per op type; one permissions map (`src/lib/permissions/map.ts`, generated from docs/design/PERMISSIONS.md) decides for both the screen and the merge; hybrid-clock order with field-level last-writer-wins; suppression is a union that never shrinks; approvals bind to a content hash. Approvals, sends, suppression changes, settings and role changes are accepted only from the Owner's key; send approval is never delegable. Any refused op is a security event.
- **Tampering.** A writer can overwrite or delete any file in a Drive folder (D651). Each device keeps its own copy of every log and key file and checks Drive's `lastModifyingUser`; a changed or removed file is restored from the local copy and logged. A rewritten log cannot forge anything because every op is signed.
- **Pickup.** One `changes.list` call a minute while the app is open, plus one read per changed log. The Owner device compacts logs. Each member uses their own AI key.
- **Owner away / hand-off.** Away dates, or 3 working days with no signed Owner op, pause sequences. The Owner seat moves only through Drive's pending-owner step, which the new Owner must accept within 7 days; if the Owner's Google account is lost, Google account recovery comes first, then a guided rebuild into a new workspace from a member's copy with an audit entry. Never a silent takeover.

## Gate evidence (multi-user fake Drive, tests/support/shared-drive.ts, D652)
| Gate | Proven by | Result |
|---|---|---|
| (a) two devices editing offline converge | tests/acceptance/bp-32-merge.test.ts "any order of the same ops gives the same state" | pass |
| (b) a Viewer's write is refused by Drive | bp-32-drive.test.ts "a Viewer can read only the view file and cannot write anywhere" | pass |
| (c) a removed member gets no new data | bp-32-drive.test.ts "a removed member's next pull gets nothing new"; DB-83, SEC-42 | pass |
| (d) a forged approval from a non-Owner is rejected by every device | bp-32-merge.test.ts forged ops; UI-09.shared | pass |
| (e) 50,000 ops merge in under 5 s | tests/perf/bp-32-merge.test.ts | pass (signatures checked in parallel batches) |
| (f) normal use inside Drive's free quotas | bp-32-drive.test.ts "an hour of normal use by four people" (well under 30 requests a minute per user; the free quota is 12,000) | pass |
| (g) an overwritten or deleted log loses nothing and is flagged | bp-32-drive.test.ts tampering (overwrite, trash, delete of log and key file) | pass |
| (h) folder hand-off between two consumer accounts | bp-32-drive.test.ts hand-off (pending until accepted, 7-day lapse) | pass on the fake; live check is issue #122 |
| (i) `writersCanShare` is off for members | bp-32-drive.test.ts (member re-share refused with 403) | pass |

The live check with three of Alicia's Google accounts (issue #122) repeats (b), (c), (h) and (i) against real Drive. Until it passes, the People screen says sharing "turns on after a one-time check with Google" and the invite button stays off outside tests.
