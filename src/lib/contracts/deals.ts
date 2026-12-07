// Contract CT-W/deals-read (D203): deals BP-17 creates (`deals`, src/lib/pipeline/deals.ts).
// Read by BP-18 (board, slip flags), BP-19 (north star), BP-27 (win/loss).
import type { DealStage } from "./enums";

export interface DealView {
  dealId: string;
  accountId: string;
  stage: DealStage;
  closeDate: string | null;
  closeDateChanges: number;
  lostReason: string | null;
  /** Last dated activity (meeting, reply, stage move), for slip flags. */
  lastActivityAt: string | null;
}

export interface DealsReader {
  open(ws: string): Promise<DealView[]>;
  forAccount(ws: string, accountId: string): Promise<DealView[]>;
}
