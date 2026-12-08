/**
 * Per-client weekly report (F-S8-10) and hidden reply categories (F-S5-09, D662). A report is built
 * from one workspace's own snapshot only. The agency can hide some reply categories from the
 * client's Owner home and weekly report (never from the reply inbox); opt-out, unsubscribe and
 * bounce can never be hidden.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";

export const UNHIDEABLE = Object.freeze(["opt_out", "unsubscribe", "bounce"] as const);
export const REPLY_CATEGORIES = ["interested", "not_now", "wrong_person", "referral", "objection", "out_of_office", "opt_out", "unsubscribe", "bounce"] as const;
export type ReplyCategory = (typeof REPLY_CATEGORIES)[number];
export const CATEGORY_LABELS: Record<ReplyCategory, string> = {
  interested: "Interested",
  not_now: "Not now",
  wrong_person: "Wrong person",
  referral: "Referral",
  objection: "Objection",
  out_of_office: "Out of office",
  opt_out: "Opt-out",
  unsubscribe: "Unsubscribe",
  bounce: "Bounce",
};

export interface WorkspaceSnapshot {
  workspaceId: string;
  sends: number;
  meetings: number;
  replies: { category: string; count: number }[];
  lessons: { statement: string; n: number }[];
}

export interface ClientReport {
  workspaceId: string;
  text: string;
  sends: number;
  meetings: number;
  replies: { category: string; count: number }[];
  lessons: { statement: string; n: number }[];
}

const unhideable = (c: string) => (UNHIDEABLE as readonly string[]).includes(c);

export function buildClientReport(s: WorkspaceSnapshot, o: { hiddenCategories: readonly string[] }): ClientReport {
  const hidden = new Set(o.hiddenCategories.filter((c) => !unhideable(c)));
  const replies = s.replies.filter((r) => !hidden.has(r.category)).map((r) => ({ category: r.category, count: r.count }));
  const totalReplies = s.replies.reduce((a, r) => a + r.count, 0);
  const interested = s.replies.find((r) => r.category === "interested")?.count ?? 0;
  const text = [
    `${totalReplies} of ${s.sends} emails got a reply.`,
    `${interested} of ${totalReplies} replies were interested.`,
    `${s.meetings} ${s.meetings === 1 ? "meeting" : "meetings"} booked.`,
  ].join(" ");
  return { workspaceId: s.workspaceId, text, sends: s.sends, meetings: s.meetings, replies, lessons: s.lessons.map((l) => ({ ...l })) };
}

export async function readHiddenCategories(db: Pick<Db, "query">, ws: string): Promise<string[]> {
  const r = await db.query<{ h: string[] }>("select hidden_reply_categories as h from workspaces where id = $1", [ws]);
  return r.rows[0]?.h ?? [];
}

export async function setHiddenCategories(db: Db, ctx: ActionContext, o: { categories: string[] }): Promise<ActionResult<{ categories: string[] }>> {
  const cats = [...new Set(o.categories)];
  if (cats.some(unhideable)) return { ok: false, code: "invalid", message: "Opt-outs, unsubscribes and bounces always show." };
  if (cats.some((c) => !(REPLY_CATEGORIES as readonly string[]).includes(c))) return { ok: false, code: "invalid", message: "That reply category isn't recognised." };
  return runAction(db, ctx, {
    name: "agency.hide_categories",
    idempotencyId: `agency.hide:${ctx.ws}:${cats.sort().join(",")}:${globalThis.crypto.randomUUID()}`,
    allowRoles: ["owner", "admin"],
    input: cats,
    subject: ctx.ws,
    run: async (tx) => {
      await tx.query("update workspaces set hidden_reply_categories = $2 where id = $1", [ctx.ws, cats]);
      return { categories: cats };
    },
  });
}
