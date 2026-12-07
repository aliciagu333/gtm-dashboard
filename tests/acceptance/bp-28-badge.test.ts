// BP-28 acceptance (tests-first, tests-ahead draft): the "What changed" changelog and badge
// (F-S7-07, D614, D615). Drafts already carry `config_version`; the badge is a join from that
// version to config_changelog; drafts generated before the change show none.
//
// Module API these tests fix:
//   @/lib/proposals/changelog
//     whatChangedBadge(db, ws, { stage, configVersion }) -> { changelogId, reason, proposalId, lessonId, href } | null
//     listChangelog(db, ws) -> Array<{ id, version, configKey, reason, at, proposalId, lessonId }>  (newest first)
//   @/lib/proposals/store  createProposal / approveProposal (see bp-28-proposals.test.ts)
// Upstream: BP-19 canary (CT-3) through tests/support/learning-seams.ts.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { DAY, EVIDENCE, SKELETON_DIFF, T_FRI, fakeRegression, ownerActor, proposerActor, seedAgentConfig, seeded, wsOf } from "../support/learning";
import { checkRollback, keepChange, versionForNewSequence } from "../support/learning-seams";
import { createProposal, approveProposal } from "@/lib/proposals/store";
import { whatChangedBadge, listChangelog } from "@/lib/proposals/changelog";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function applied() {
  const d = (db = await openMemoryDb());
  const ws = await wsOf(d);
  await seedAgentConfig(d, ws, { stage: "seed", version: 1 });
  const c = await createProposal(d, { ...proposerActor(ws) }, { bucket: "processes", cycle: "2026-W50", title: "Shorter first emails", configKey: "skeletons", diff: SKELETON_DIFF, evidence: EVIDENCE, nowMs: T_FRI });
  const id = (c as { data: { id: string } }).data.id;
  const { runner } = fakeRegression();
  const r = await approveProposal(d, ownerActor(ws), { proposalId: id, nowMs: T_FRI }, { regression: runner });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return { d, ws, id };
}

describe("BP-28 What changed badge (F-S7-07)", () => {
  // @spec: prompts/BP-28-learning-extras.md "Given an applied lesson Then every draft generated under its version shows a \"What changed\" badge linking to it, and older drafts show none (F-S7-07)."
  it("every draft under the new version has a badge linking to its changelog row; version-1 drafts have none", async () => {
    const { d, ws, id } = await applied();
    const rand = seeded(5);
    const versions: number[] = [];
    for (let i = 0; i < 100; i++) versions.push(await versionForNewSequence(d, ws, { stage: "seed", rand }));
    expect(versions).toContain(2);
    expect(versions).toContain(1);
    const [row] = await listChangelog(d, ws);
    for (const v of new Set(versions)) {
      const badge = await whatChangedBadge(d, ws, { stage: "seed", configVersion: v });
      if (v === 2) {
        expect(badge).toMatchObject({ changelogId: row.id, proposalId: id });
        expect(badge!.reason).toMatch(/Shorter first emails/);
        expect(badge!.href).toContain(String(row.id));
      } else {
        expect(badge).toBeNull();
      }
    }
  });

  // @spec: prompts/BP-28-learning-extras.md "drafts generated before the change show no badge, and a regenerated draft gets the new one"
  it("after Keep, a regenerated draft gets the new version and its badge", async () => {
    const { d, ws } = await applied();
    expect((await keepChange(d, ownerActor(ws), { configKey: "skeletons", nowMs: T_FRI + 3 * DAY })).ok).toBe(true);
    const rand = seeded(9);
    for (let i = 0; i < 50; i++) expect(await versionForNewSequence(d, ws, { stage: "seed", rand })).toBe(2);
    expect(await whatChangedBadge(d, ws, { stage: "seed", configVersion: 2 })).not.toBeNull();
    expect(await whatChangedBadge(d, ws, { stage: "seed", configVersion: 1 })).toBeNull();
  });

  // @spec: prompts/BP-28-learning-extras.md "Versions are immutable and the changelog is visible."
  it("the changelog lists versions with dates and reasons, newest first, and a rollback adds a row instead of editing one", async () => {
    const { d, ws } = await applied();
    const first = await listChangelog(d, ws);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ version: 2, configKey: "skeletons" });
    expect(first[0].at).toBeTruthy();
    await checkRollback(d, ws, { configKey: "skeletons", nowMs: T_FRI + DAY, signals: { complaintRate: 0.001 } });
    const after = await listChangelog(d, ws);
    expect(after).toHaveLength(2);
    expect(after[1]).toEqual(first[0]);
    expect(after[0].reason).toMatch(/roll(ed)?[ -]?back/i);
  });
});
