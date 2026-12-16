/**
 * BP-12b's seam to BP-11, BP-12a and BP-09 (D203 contracts wave, D451/D462). Each name is the
 * real module now that those prompts are in (D463): one re-export each, so callers never change.
 */
export { OPT_OUT_LINE, unsubscribeMailto, optOutFooter } from "@/lib/compliance/optout";
export { sendStep } from "./dispatch";
export type { StepSendOutcome as StepSendResult, DispatchDeps } from "./dispatch";
export { undoApproval } from "@/lib/approval/approve";
export type { ApprovalCtx } from "@/lib/approval/approve";
