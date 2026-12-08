// Types for the verify ladder so tests that iterate its output stay type-checked
// under strict (the implementation is tooling/verify.mjs).
export interface Rung {
  name: string;
  type: string;
  activatedBy?: string;
  commands: string[];
}
export interface RungResult {
  name: string;
  applicable?: boolean;
  testsRun?: number;
  failed?: number;
  seconds?: number;
  scoped?: boolean;
}
export function ladder(mode: string): Rung[];
export function activeRungs(passingBps: string[]): Rung[];
export function checkInactiveRungs(results: RungResult[], passingBps: string[]): string[];
export function rungRecord(r: RungResult & { detail?: string }): RungResult;
