/**
 * Accounts (BP-05b): the board and the first list, read while the app opens storage, so the
 * screen's first paint is the real list (and e2e never sees a half-loaded screen, D166).
 * `failRead` (e2e only, failAccountsRead) makes this first read fail, to show the error state.
 */
import type { Db } from "@/lib/db/open";
import { segmentBoard, type SegmentCard } from "@/lib/accounts/segments";
import { readAccountList, type AccountListData } from "@/lib/accounts/list";
import { listStateFromSearch } from "@/lib/accounts/url-state";

export interface AccountsInitial {
  board: { stage: string | null; segments: SegmentCard[] };
  segmentId: string | null;
  list: AccountListData | "error";
}

export async function loadAccountsInitial(db: Db, ws: string, opts: { search: string; locale: string; failRead?: boolean }): Promise<AccountsInitial> {
  const board = await segmentBoard(db, ws, { locale: opts.locale });
  const tab = listStateFromSearch(opts.search).tab;
  const tabbed = board.segments.length >= 2;
  const segmentId = tabbed ? (board.segments.find((s) => s.segmentId === tab)?.segmentId ?? board.segments[0].segmentId) : null;
  if (opts.failRead) return { board, segmentId, list: "error" };
  try {
    return { board, segmentId, list: await readAccountList(db, ws, { segmentId }) };
  } catch {
    return { board, segmentId, list: "error" };
  }
}
