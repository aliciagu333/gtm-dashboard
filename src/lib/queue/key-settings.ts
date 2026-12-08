/** SETTINGS.keys (D400): shortcut on/off and remaps in the Owner's user_settings row. */
import type { Db } from "../db/open";
import type { ActionContext } from "../db/action";
import { runAction } from "../db/action";
import { DEFAULT_KEYS, remapKey, type DeckAction, type KeyMap } from "./keys";

export interface KeySettings {
  enabled: boolean;
  keys: KeyMap;
}

const ACTIONS = Object.keys(DEFAULT_KEYS) as DeckAction[];

function ownerSettingsSql(): string {
  return `select us.id, us.shortcuts_enabled, us.key_remaps from user_settings us
            join memberships m on m.id = us.membership_id
           where m.workspace_id = $1 and m.role = 'owner' order by m.created_at limit 1`;
}

function merge(remaps: unknown): KeyMap {
  const keys: KeyMap = { ...DEFAULT_KEYS };
  if (remaps && typeof remaps === "object") {
    for (const a of ACTIONS) {
      const v = (remaps as Record<string, unknown>)[a];
      if (typeof v === "string" && /^[a-z0-9]$/.test(v)) keys[a] = v;
    }
  }
  return keys;
}

export async function getKeySettings(db: Pick<Db, "query">, ws: string): Promise<KeySettings> {
  const r = await db.query<{ shortcuts_enabled: boolean; key_remaps: unknown }>(ownerSettingsSql(), [ws]);
  const row = r.rows[0];
  if (!row) return { enabled: true, keys: { ...DEFAULT_KEYS } };
  return { enabled: row.shortcuts_enabled !== false, keys: merge(row.key_remaps) };
}

export type SaveKeysResult = { ok: true; settings: KeySettings } | { ok: false; message: string };

export async function saveKeySettings(db: Db, ctx: ActionContext, input: { enabled: boolean; remap: Partial<Record<DeckAction, string>> }): Promise<SaveKeysResult> {
  const current = await getKeySettings(db, ctx.ws);
  let keys = current.keys;
  for (const a of ACTIONS) {
    const k = input.remap[a];
    if (k === undefined || k === keys[a]) continue;
    const r = remapKey(keys, a, k);
    if (!r.ok) return { ok: false, message: r.message };
    keys = r.keys;
  }
  const remaps: Partial<KeyMap> = {};
  for (const a of ACTIONS) if (keys[a] !== DEFAULT_KEYS[a]) remaps[a] = keys[a];
  const res = await runAction(db, ctx, {
    name: "settings.keys",
    idempotencyId: `keys:${crypto.randomUUID()}`,
    run: async (tx) => {
      const row = (await tx.query<{ id: string }>(ownerSettingsSql(), [ctx.ws])).rows[0];
      if (!row) throw new Error("no settings row for the Owner");
      await tx.query("update user_settings set shortcuts_enabled = $2, key_remaps = $3::jsonb where id = $1", [row.id, input.enabled, JSON.stringify(remaps)]);
      return null;
    },
  });
  if (!res.ok) return { ok: false, message: res.message };
  return { ok: true, settings: { enabled: input.enabled, keys } };
}
