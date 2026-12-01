# Spec audit: DATA_MODEL, AGENTS, GUARDRAILS_CODE, LEARNING, LINKEDIN_HELPER
> Purpose: fresh-eyes review of the five build specs against D79–D99, the fixed rules and FEATURES v3.0 · Load: warm · Updated: 2026-12-01 · Decision: D100 · Status: all critical and major fixes applied 2026-12-01; open questions decided in D101

## Verdict
The main paths are sound and every fixed rule holds. The audit found 4 critical gaps in edge cases and 17 major issues. All are fixed.

## Critical (fixed)
- **C1.** The send gate didn't check reply capture. Fix: GC-J1, added to the DATA_MODEL can_send list.
- **C2.** LinkedIn steps couldn't be cancelled or blocked. Fix: GC-J2 `canCopy`; suppress() now also cancels to_paste steps.
- **C3.** "Not interested" closing note was inconsistent across specs. Fix: no note (D101); AGENTS #10 and GC-D2 updated.
- **C4.** Re-labelling a reply could undo an opt-out. Fix: a re-label may add a suppression, never remove one (GC-D4, DATA_MODEL replies trigger).

## Major (fixed)
- **M1.** One reply-intent list (DATA_MODEL enum) is now used everywhere.
- **M2.** A reply blocks the whole account; out-of-office pauses only.
- **M3.** An edit after approval voids all unsent steps and needs Owner re-approval.
- **M4.** The `held` state is renamed `preflight`, and the 60 s hold is superseded (F-S4-03).
- **M5.** There is one gate order, shared by GUARDRAILS_CODE and DATA_MODEL.
- **M6.** The bulk hold-back list now includes the F-S3-15 unusual items.
- **M7.** An open reply check blocks the whole account.
- **M8.** "Fresh trigger" is defined (GC-J3).
- **M9.** The LinkedIn helper's permissions are consistent, and F-S4-18 is rewritten.
- **M10.** Clipboard write happens before opening the tab.
- **M11.** The reviewer must pass on all 3 runs.
- **M12.** Names now follow DATA_MODEL, and the agent_configs table and config_version were added.
- **M13.** Thompson sampling is clarified (Owner still approves every sequence).
- **M14.** "Draft anyway" is clarified (PERMISSIONS).
- **M15.** LinkedIn connect steps were added (channel enum, helper).
- **M16.** A wrong-person reply approved before 48h still sends (GC-J4).
- **M17.** The cost-cap behaviour is consistent.

## Minor (fixed)
Sample-size figures (750 per arm; about 1,300 accounts a year); lnkd.in blocked; li_daily_cap 0–30; one "Mark sent" label; researcher keeps its tier; recycle window 90–180; Keep/Undo when delegated; two triage run IDs; first-send definition; pasted LinkedIn replies as founder input; capacity respects the time budget.

## Coverage
All 108 Must features are in DATA_MODEL §10. Behaviour rules were added for:
- F-S5-12 (GC-J1)
- F-S3-15 (GC-A5)
- F-S4-04 (GC-J5)
- F-S5-03 (GC-J6)
- F-S2-03 (AGENTS §9)
- F-S4-16 (AGENTS §9)

## Facts checked
- **Model prices:** Claude prices match the official pricing page. The Haiku price holds for prompts of 100k tokens or fewer.
- **Data-source rate limits:** Companies House, EDGAR and GitHub limits are confirmed.
- **LinkedIn findings:** the extension-scan reports (6,236 IDs) and the Chrome default of no web-accessible resources are confirmed.
