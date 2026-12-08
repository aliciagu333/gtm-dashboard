// CT-W/notify-founder (D203): BP-09's real notifier (src/lib/notify/notify.ts) over
// notifications_outbox passes the same conformance suite as the fake. The suite's workspace labels
// map to real workspace rows.
import { createHash } from "node:crypto";
import { notifierConformance } from "../../support/contracts/wave";
import { openMemoryDb } from "../../support/db";
import { createFounderNotifier } from "@/lib/notify/notify";
import type { FounderNotifier } from "@/lib/contracts/notify";

const uuidOf = (label: string) => {
  const h = createHash("sha256").update(label).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

notifierConformance("real notifier over notifications_outbox (BP-09)", async () => {
  const db = await openMemoryDb();
  const known = new Set<string>();
  const ws = async (label: string) => {
    const id = uuidOf(`ws:${label}`);
    if (!known.has(id)) {
      await db.raw.query("insert into workspaces (id, name) values ($1, $2) on conflict do nothing", [id, label]);
      known.add(id);
    }
    return id;
  };
  const real = createFounderNotifier(db);
  const n: FounderNotifier = {
    notify: async (w, x) => real.notify(await ws(w), x),
    unread: async (w) => real.unread(await ws(w)),
    markRead: async (w, id) => real.markRead(await ws(w), id),
  };
  return n;
});
