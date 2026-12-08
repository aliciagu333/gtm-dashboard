# Slot map (D208)
> Purpose: every remaining prompt's fixed numbers, so no builder picks one · Load: hot for builders · Updated: 2026-12-08 · Format: STANDARDS.md §1 · Decisions: D208

Copy your row. Never pick a number. If your row is missing something you need, add one line under "Clashes" in your build-log file; the integrator resolves it.

## Per-prompt numbers
| Prompt | Migration block (3 versions) | D# block | Status on 12-08 |
|---|---|---|---|
| BP-06 | v16-v18 | D380-D389 | todo |
| BP-07 | v19-v21 | D390-D399 | todo |
| BP-08 | v22-v24 | D400-D409 | todo |
| BP-09 | v25-v27 | D410-D419 | todo |
| BP-10 | v28-v30 | D430-D439 | todo |
| BP-11 | v31-v33 | D440-D449 | todo |
| BP-12a | v34-v36 | D450-D459 | todo |
| BP-12b | v37-v39 | D460-D469 | todo |
| BP-13 | v40-v42 | D470-D479 | todo |
| BP-13b | v43-v45 | D480-D489 | todo |
| BP-14 | v46-v48 | D490-D499 | todo |
| BP-15 | v49-v51 | D500-D509 | todo |
| BP-16 | v52-v54 | D510-D519 | passing |
| BP-17 | v55-v57 | D520-D529 | in_progress |
| BP-18 | v58-v60 | D530-D539 | todo |
| BP-19 | v61-v63 | D540-D549 | todo |
| BP-20 | v64-v66 | D550-D559 | in_progress |
| BP-23 | v67-v69 | D560-D569 | todo |
| BP-24 | v70-v72 | D570-D579 | todo |
| BP-25 | v73-v75 | D580-D589 | todo |
| BP-26 | v76-v78 | D590-D599 | todo |
| BP-27 | v79-v81 | D600-D609 | todo |
| BP-28 | v82-v84 | D610-D619 | todo |
| BP-29 | v85-v87 | D620-D629 | todo |
| BP-30 | v88-v90 | D630-D639 | todo |
| BP-32 | v94-v96 | D650-D659 | todo |
| BP-33 | v97-v99 | D660-D669 | todo |

Migration blocks come from `src/lib/contracts/migration-plan.ts` (the test `tests/unit/contracts/migration-plan.test.ts` enforces them). A D# outside the block is a clash: take the next free number in D670+ and note it in your build log.

## Setup-wizard step order (SCREENS_SPEC §2; `registry.register` refuses a duplicate order)
| Order | Step | Home |
|---|---|---|
| 15 / 20 | notice, company | BP-04a |
| 30 / 35 / 50 | stage, sales cycle, time and pace | BP-04b |
| 40 | step 0 (read my website) | BP-05a |
| 60 | inbox | BP-11 |
| 80 | sending health | BP-11 |
| 90 | legal identity | BP-11 |
| 95 | booking link | BP-16 (moved from 90 by BP-11, D446) |

Clash resolved: BP-11 and BP-16 both took 90. Final: legal 90, booking 95. No other remaining prompt adds a setup step; a new one needs an order in a gap (65, 70, 85, 100+) written here first. `tests/unit/setup-step-order-unique.test.ts` (BP-11) fails any duplicate.

## Eval sets
BP-20 owns `tests/evals/registry.json` and the generator `scripts/evals/generate-sets.mjs`; E1-E4, E6, E7, E10 are already on main. BP-07 does not create a second E2/E3: it adds its cases and cassettes to the existing E2 (voice) and E3 (draft quality) through the generator, and its tests read the registry. Any new set takes the next free name (E11, E12 ...) and is added to the registry in the same PR. D396 clash: resolved this way.

## Founder journey (one file per prompt)
`tests/e2e/journey/founder-journey.spec.ts` stays as it is (BP-01 to BP-05b, BP-16). From now on a prompt adds its journey step as its own file `tests/e2e/journey/steps/BP-NN.spec.ts` (a normal Playwright spec using `../../_support`), never by editing the shared file. Run order is alphabetical by file name, which equals slot order (BP-06 ... BP-33). The integrator checks after each batch that the whole journey still fits its time budget (D579); if not it is split into shards, timeouts are not raised blindly.

## Registry lists (one place each, append your own line, never reorder)
| List | File | Rule |
|---|---|---|
| Setup steps | `src/lib/contracts/setup-steps.ts` registry; orders in the table above | order from this map |
| Eval sets | `tests/evals/registry.json` | see Eval sets above |
| Migrations | `src/lib/db/migrations.ts` | only versions in your block |
| Nav items / routes | `src/lib/contracts/routes.ts` | only the slot named for your prompt |
| Provider seams | `src/lib/contracts/providers-real.ts` | one `provide(...)` per seam you own |
| Control and contract rows | `tests/contracts/registry.json` | append rows tagged with your prompt id |
Two PRs appending to the same list conflict at the end of the file; the integrator resolves it by keeping both.

## Cross-prompt seams
Shared names are in the project's `sending-seams` note and in `src/lib/contracts/`. Consumers call `provider(name)`; homes add `provide(...)` in `providers-real.ts`.
