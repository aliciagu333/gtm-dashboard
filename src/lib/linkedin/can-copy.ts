// BP-14 GC-J2: LinkedIn items obey the same stops as email. canCopy(item) runs at render (the list
// hides the button and shows the reason) and again on click (a stale tab is refused). The order is
// GUARDRAILS_CODE's: kill switch, pause, Owner away, suppression, account stopped, open reply check.

export interface CopyState {
  killSwitch: boolean;
  paused: boolean;
  ownerAway: boolean;
  suppressed: boolean;
  accountStopped: boolean;
  openReplyCheck: boolean;
}

export type CopyReason = "kill_switch" | "paused" | "owner_away" | "suppressed" | "account_stopped" | "open_reply_check";
export type CopyVerdict = { ok: true } | { ok: false; reason: CopyReason; message: string };

const ORDER: ReadonlyArray<[keyof CopyState, CopyReason, string]> = [
  ["killSwitch", "kill_switch", "Outreach is switched off (kill switch). Turn it back on in Settings to copy messages."],
  ["paused", "paused", "Outreach is paused. Resume it to copy LinkedIn messages."],
  ["ownerAway", "owner_away", "You're marked as away, so outreach waits until you're back."],
  ["suppressed", "suppressed", "This person opted out. Nothing more goes to them."],
  ["accountStopped", "account_stopped", "This account's outreach has stopped (they replied or it ended)."],
  ["openReplyCheck", "open_reply_check", "A reply check is still open for this account. Answer it first."],
];

export function canCopy(s: CopyState): CopyVerdict {
  for (const [flag, reason, message] of ORDER) {
    if (s[flag]) return { ok: false, reason, message };
  }
  return { ok: true };
}
