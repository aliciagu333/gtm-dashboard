/**
 * Accounts (BP-05b): the board and the first list, read while the app opens storage, so the
 * screen's first paint is the real list (and e2e never sees a half-loaded screen, D166).
 * `failRead` (e2e only, failAccountsRead) makes this first read fail, to show the error state.
 */
import type { Db } from "@/lib/db/open";
import { segmentBoard, type SegmentCard } from "@/lib/accounts/segments";
import { readAccountList, type AccountListData } from "@/lib/accounts/list";
import { listStateFromSearch, type ListState } from "@/lib/accounts/url-state";

export interface AccountsInitial {
  board: { stage: string | null; segments: SegmentCard[] };
  segmentId: string | null;
  list: AccountListData | "error";
  /** Tab, sort and filters from the URL, so Back paints the same view at once (UI-55). */
  listState: ListState;
}

export async function loadAccountsInitial(db: Db, ws: string, opts: { search: string; locale: string; failRead?: boolean }): Promise<AccountsInitial> {
  const board = await segmentBoard(db, ws, { locale: opts.locale });
  const listState = listStateFromSearch(opts.search);
  const tab = listState.tab;
  const tabbed = board.segments.length >= 2;
  const segmentId = tabbed ? (board.segments.find((s) => s.segmentId === tab)?.segmentId ?? board.segments[0].segmentId) : null;
  if (opts.failRead) return { board, segmentId, list: "error", listState };
  try {
    return { board, segmentId, list: await readAccountList(db, ws, { segmentId }), listState };
  } catch {
    return { board, segmentId, list: "error", listState };
  }
}
