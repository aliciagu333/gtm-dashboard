"use client";

/**
 * The founder's in-app notifications (BP-09, D410): titles and in-app links only, never a message
 * body. New ones also show as a browser notification when the founder allowed them and the tab is
 * in the background.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { NotificationItem } from "@/lib/notify/outbox";
import { subscribeChanges } from "@/lib/db/changes";
import { Button } from "@/components/ds/Button";

export function NotificationsList({ db, ws, ctx }: { db: Db; ws: string; ctx: ActionContext }) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const seen = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    const { listNotifications } = await import("@/lib/notify/outbox");
    const r = await listNotifications(db, ws, { limit: 20 });
    const unread = r.items.filter((i) => !i.read);
    if (seen.current) {
      const fresh = unread.filter((i) => !seen.current!.has(i.id));
      const { showBrowserNotification } = await import("@/lib/notify/browser");
      for (const f of fresh) showBrowserNotification(f.title);
    }
    seen.current = new Set(r.items.map((i) => i.id));
    setItems(unread);
  }, [db, ws]);

  useEffect(() => {
    void load();
    return subscribeChanges(() => void load());
  }, [load]);

  if (items.length === 0) return null;
  return (
    <section aria-labelledby="notif-h" className="stack">
      <h2 id="notif-h">Notifications</h2>
      <ul className="stack">
        {items.map((n) => (
          <li key={n.id} className="wrap">
            {n.link ? <a href={n.link}>{n.title}</a> : n.title}{" "}
            <Button
              contract="NOTIFY.read"
              onClick={async () => {
                const { markNotificationRead } = await import("@/lib/notify/outbox");
                await markNotificationRead(db, ctx, { id: n.id });
                await load();
              }}
            >
              Mark read
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
