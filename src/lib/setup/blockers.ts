/**
 * Blockers panel (SCREENS_SPEC §1 item 2; GC-A7 shown here, enforced in BP-12a). Lists, in
 * plain words, every unfinished setup item that stops sending, each with a status and one
 * action. Read-only: listing never writes (UI-28). The Gmail item reads BP-03e's mailboxes
 * table when it exists; until then Gmail is never connected.
 */
import type { PgClient } from "../db/client";
import { legalIdentityStatus } from "../legal/identity";

export type BlockerId = "setup" | "gmail" | "claude_key" | "backup";

export interface Blocker {
  id: BlockerId;
  label: string;
  status: string;
  action: string;
}

export interface BlockerList {
  heading: "Nothing can send yet" | null;
  items: Blocker[];
}

export const BLOCKER_TEXT: Record<BlockerId, Blocker> = {
  setup: { id: "setup", label: "Finish setup", status: "Not done", action: "Continue" },
  gmail: { id: "gmail", label: "Connect Gmail", status: "Not done", action: "Connect" },
  claude_key: { id: "claude_key", label: "Add your Claude key", status: "Not done", action: "Add key" },
  backup: { id: "backup", label: "Backups", status: "Not verified", action: "Fix" },
};

type Reader = Pick<PgClient, "query">;

async function gmailConnected(db: Reader, ws: string): Promise<boolean> {
  const t = await db.query<{ t: string | null }>("select to_regclass('public.mailboxes')::text as t");
  if (!t.rows[0]?.t) return false;
  const r = await db.query<{ n: number }>("select count(*)::int as n from mailboxes where workspace_id = $1", [ws]);
  return Number(r.rows[0].n) > 0;
}

export async function listBlockers(db: Reader, input: { ws: string; hasClaudeKey: boolean }): Promise<BlockerList> {
  const items: Blocker[] = [];
  const w = await db.query<{ s: string | null }>("select current_stage as s from workspaces where id = $1", [input.ws]);
  // DB-102: a workspace that never chose a stage gets "Finish setup", never a default stage.
  // D269: the footer's legal details are a setup step too, and nothing sends without them.
  if (!w.rows[0]?.s || !(await legalIdentityStatus(db, input.ws)).complete) items.push({ ...BLOCKER_TEXT.setup });
  if (!(await gmailConnected(db, input.ws))) items.push({ ...BLOCKER_TEXT.gmail });
  if (!input.hasClaudeKey) items.push({ ...BLOCKER_TEXT.claude_key });
  const b = await db.query<{ n: number }>("select count(*)::int as n from backups where verified_at is not null");
  if (Number(b.rows[0].n) === 0) items.push({ ...BLOCKER_TEXT.backup });
  return { heading: items.length ? "Nothing can send yet" : null, items };
}
