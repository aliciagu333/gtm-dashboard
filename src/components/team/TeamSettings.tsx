"use client";

/**
 * Settings for a shared workspace (BP-32): People (invite, role, remove with Undo, delegation, Viewer
 * kits, Owner hand-off), Workspace (Viewer redaction), Away dates, your email sharing level and the
 * audit CSV. Every control asks the one permissions map: refused controls are greyed with a reason
 * (Admin, Member) or hidden (Viewer), and the action wrapper refuses a direct call the same way.
 * Invites use Drive's own share notification, never Gmail (D116).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { canDo } from "@/lib/permissions/map";
import {
  loadTeam,
  setMemberRole,
  removeMembership,
  undoRemoveMembership,
  setDelegation,
  setCanReadKits,
  setRedaction,
  setSharingLevel,
  offerHandoff,
  ROLE_WORDS,
  type TeamView,
  type TeamMemberView,
} from "@/lib/shared/team";
import { inviteMember, RECALL_NOTE } from "@/lib/shared/invites";
import { setAway } from "@/lib/shared/away";
import { exportAuditCsv } from "@/lib/audit/export";
import type { SharingLevel } from "@/lib/shared/sharing";
import { Button } from "../ds/Button";

import type { TeamSection } from "./sections";
export { TEAM_SECTIONS, type TeamSection } from "./sections";

export interface TeamSettingsProps {
  db: Db;
  ctx: ActionContext;
  myMembershipId: string | null;
  section: TeamSection | null;
  nowMs: () => number;
  /** Drive sharing is on (the fake in tests; the real folder after the live check, issue in build log). */
  sharingReady: boolean;
}

const DELEGATION_SWITCHES: Array<{ action: "keep_undo" | "proposals" | "unverified_ack"; label: string }> = [
  { action: "keep_undo", label: "Keep and Undo learned rules" },
  { action: "proposals", label: "Improvement proposals" },
  { action: "unverified_ack", label: "Unverified facts" },
];

function Switch({ on, label, disabled, reason, onToggle, contract }: { on: boolean; label: string; disabled?: boolean; reason?: string; onToggle: () => void; contract: string }) {
  return (
    <span className="field-inline">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-disabled={disabled ? "true" : undefined}
        aria-label={label}
        title={disabled ? reason : undefined}
        className="btn switch"
        data-contract={contract}
        onClick={disabled ? undefined : onToggle}
      >
        <span className="switch-track" aria-hidden="true">
          <span className="switch-thumb" />
        </span>
      </button>
      <span aria-hidden="true">{label}</span>
    </span>
  );
}

export function TeamSettings({ db, ctx, myMembershipId, section, nowMs, sharingReady }: TeamSettingsProps) {
  const [team, setTeam] = useState<TeamView | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [email, setEmailInput] = useState("");
  const [role, setRole] = useState<"admin" | "member" | "viewer">("member");
  const [confirmRemove, setConfirmRemove] = useState<TeamMemberView | null>(null);
  const [undo, setUndo] = useState<{ m: TeamMemberView } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [handoffTo, setHandoffTo] = useState<TeamMemberView | null>(null);
  const [awayFrom, setAwayFrom] = useState("");
  const [awayUntil, setAwayUntil] = useState("");
  // The sharing level picked here shows at once; it goes back if the save fails.
  const [pickedLevel, setPickedLevel] = useState<SharingLevel | null>(null);

  const refresh = useCallback(async () => setTeam(await loadTeam(db, ctx.ws, nowMs())), [db, ctx.ws, nowMs]);
  useEffect(() => {
    void refresh();
    return () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    };
  }, [refresh]);

  const can = (op: string, owned = false) => canDo(ctx.role, op, { owned, delegations: [] });
  const owner = team?.members.find((m) => m.role === "owner");
  const ownerName = owner?.label ?? "the Owner";
  const report = async (p: Promise<{ ok: boolean; message?: string }>, done: string) => {
    setError(null);
    try {
      const r = await p;
      if (!r.ok) {
        setError(r.message ?? "That didn't work. Try again.");
        return false;
      }
      setStatus(done);
      await refresh();
      return true;
    } catch {
      setError("That didn't work. Try again.");
      return false;
    }
  };
  const show = (s: TeamSection) => section === null || section === s;

  if (!team) return <p className="wrap">Loading your team…</p>;

  const onInvite = async () => {
    const r = await inviteMember(db, ctx, { email, role, driveCreatedTimeMs: nowMs() });
    if (!r.ok) {
      setError(r.message);
      return;
    }
    setError(null);
    setStatus(`Invited ${email.trim().toLowerCase()}. Google Drive sends them the invite.`);
    setEmailInput("");
    await refresh();
  };
  const onRemove = async (m: TeamMemberView) => {
    setConfirmRemove(null);
    if (await report(removeMembership(db, ctx, { membershipId: m.id }), `Removed ${m.label}.`)) {
      setUndo({ m });
      if (undoTimer.current) clearTimeout(undoTimer.current);
      undoTimer.current = setTimeout(() => setUndo(null), 10_000);
    }
  };
  const onUndo = async () => {
    if (!undo) return;
    const m = undo.m;
    setUndo(null);
    await report(undoRemoveMembership(db, ctx, { membershipId: m.id, previous: m.status === "pending" ? "pending" : "active" }), `${m.label} is back.`);
  };
  const onSaveAway = async () => {
    const start = Date.parse(`${awayFrom}T00:00:00Z`);
    const end = Date.parse(`${awayUntil}T23:59:59Z`);
    await report(setAway(db, ctx, { startMs: start, endMs: end }), "Away dates saved. Sequences pause while you're away.");
  };
  const onExport = async () => {
    setError(null);
    try {
      const csv = await exportAuditCsv(db, ctx);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "audit-log.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus("Audit log exported.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The export didn't work. Try again.");
    }
  };

  const me = team.members.find((m) => m.id === myMembershipId) ?? null;
  const admins = team.members.filter((m) => m.role === "admin" && m.status === "active");

  return (
    <div className="team-settings">
      {error ? (
        <p role="alert" className="field-error wrap">
          {error}
        </p>
      ) : null}

      {show("people") ? (
        <section role="region" aria-labelledby="team-people-h">
          <h2 id="team-people-h">People</h2>
          {!sharingReady ? <p className="wrap">Inviting teammates turns on after a one-time check with Google.</p> : null}
          {can("member.invite").ok ? (
            <div className="field" data-contract="PEOPLE.invite">
              <label htmlFor="invite-email">Email</label>
              <input id="invite-email" type="email" value={email} onChange={(e) => setEmailInput(e.target.value)} autoComplete="off" />
              <label htmlFor="invite-role">Role</label>
              <select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
                <option value="admin">Admin</option>
                <option value="member">Member</option>
                <option value="viewer">Viewer</option>
              </select>
              <Button contract="CMP.invite.send" primary onClick={onInvite} disabled={!sharingReady}>
                Invite
              </Button>
              <p className="wrap">{RECALL_NOTE}</p>
            </div>
          ) : null}
          <table className="team-table">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Role</th>
                <th scope="col">State</th>
                <th scope="col">Settings</th>
              </tr>
            </thead>
            <tbody>
              {team.members.map((m) => {
                const isOwner = m.role === "owner";
                const editable = !isOwner && can("member.role").ok;
                return (
                  <tr key={m.id}>
                    <td className="wrap">{m.label}</td>
                    <td>
                      {isOwner ? (
                        ROLE_WORDS.owner
                      ) : null}
                      {!isOwner && editable ? (
                        <select
                          aria-label={`Role for ${m.label}`}
                          data-contract="PEOPLE.role"
                          value={m.role}
                          onChange={(e) => void report(setMemberRole(db, ctx, { membershipId: m.id, role: e.target.value as "admin" | "member" | "viewer" }), `${m.label} is now ${ROLE_WORDS[e.target.value as "admin"]}.`)}
                        >
                          <option value="admin">Admin</option>
                          <option value="member">Member</option>
                          <option value="viewer">Read-only</option>
                        </select>
                      ) : null}
                      {isOwner ? null : <span className="label">{ROLE_WORDS[m.role]}</span>}
                    </td>
                    <td>{m.status === "pending" ? "Pending" : "Active"}</td>
                    <td>
                      {m.role === "admin" && can("owner.delegate").ok ? (
                        <fieldset className="team-switches" data-contract="PEOPLE.delegate">
                          <legend className="sr-only">Hand over to {m.label}</legend>
                          {DELEGATION_SWITCHES.map((s) => (
                            <Switch
                              key={s.action}
                              contract={`CMP.switch.${s.action}`}
                              label={s.label}
                              on={m.delegations.includes(s.action)}
                              onToggle={() => void report(setDelegation(db, ctx, { membershipId: m.id, action: s.action, on: !m.delegations.includes(s.action) }), "Saved.")}
                            />
                          ))}
                        </fieldset>
                      ) : null}
                      {m.role === "viewer" && can("member.kits").ok ? (
                        <div data-contract="PEOPLE.kits">
                          <Switch
                            contract="CMP.switch.kits"
                            label="Can read meeting kits"
                            on={m.canReadKits}
                            onToggle={() => void report(setCanReadKits(db, ctx, { membershipId: m.id, on: !m.canReadKits }), "Saved.")}
                          />
                        </div>
                      ) : null}
                      {editable && can("member.remove").ok ? (
                        <button type="button" className="btn" data-contract="PEOPLE.remove" aria-label={`Remove ${m.label}`} onClick={() => setConfirmRemove(m)}>
                          Remove
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {confirmRemove ? (
            <div role="dialog" aria-modal="true" aria-labelledby="remove-h" className="dialog">
              <h3 id="remove-h" className="dialog-title wrap">
                Remove {confirmRemove.label}?
              </h3>
              <p className="wrap">They lose access in Google Drive at once. {RECALL_NOTE}</p>
              <div className="action-row">
                <Button contract="CMP.dialog.cancel" onClick={() => setConfirmRemove(null)}>
                  Cancel
                </Button>
                <Button contract="CMP.dialog.confirm" primary onClick={() => void onRemove(confirmRemove)}>
                  Remove
                </Button>
              </div>
            </div>
          ) : null}
          {can("owner.handoff").ok ? (
            <div className="field">
              {team.handoff ? (
                <p className="wrap">Waiting for {team.handoff.toLabel} to accept. Nothing changes until they do.</p>
              ) : (
                <>
                  <button type="button" className="btn" data-contract="OWNER.handoff" aria-expanded={handoffOpen} aria-controls="handoff-list" onClick={() => setHandoffOpen((v) => !v)}>
                    Hand off the Owner seat
                  </button>
                  {handoffOpen ? (
                    <ul id="handoff-list" role="listbox" aria-label="Hand off to" className="switcher-list">
                      {admins.length === 0 ? <li role="option" aria-selected="false" aria-disabled="true">Add an Admin first</li> : null}
                      {admins.map((a) => (
                        <li key={a.id} role="option" aria-selected={handoffTo?.id === a.id} tabIndex={0} onClick={() => setHandoffTo(a)} onKeyDown={(e) => e.key === "Enter" && setHandoffTo(a)}>
                          {a.label}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {handoffTo ? (
                    <div className="action-row">
                      <p className="wrap">{handoffTo.label} becomes the Owner only after they accept within 7 days. You stay an Admin.</p>
                      <Button
                        contract="CMP.handoff.confirm"
                        primary
                        onClick={async () => {
                          await report(offerHandoff(db, ctx, { toMembershipId: handoffTo.id, nowMs: nowMs() }), "Hand-off offered.");
                          setHandoffOpen(false);
                          setHandoffTo(null);
                        }}
                      >
                        Confirm hand-off
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      {show("workspace") ? (
        <section aria-labelledby="team-ws-h">
          <h2 id="team-ws-h">Viewers</h2>
          <div data-contract="WS.redaction">
            <Switch
              contract="CMP.switch.redaction"
              label="Hide draft and reply text from Viewers"
              on={team.redaction}
              disabled={!can("workspace.redaction").ok}
              reason={`Needs Owner — ask ${ownerName}`}
              onToggle={() => void report(setRedaction(db, ctx, { on: !team.redaction }), "Saved. The Viewers' page is rebuilt.")}
            />
          </div>
        </section>
      ) : null}

      {show("away") && can("owner.away").ok ? (
        <section aria-labelledby="team-away-h">
          <h2 id="team-away-h">Away</h2>
          <p className="wrap">While you&rsquo;re away, sequences pause and nothing sends. Nothing piles up for your return.</p>
          <div className="field" data-contract="AWAY.set">
            <label htmlFor="away-from">From</label>
            <input id="away-from" type="date" value={awayFrom} onChange={(e) => setAwayFrom(e.target.value)} />
            <label htmlFor="away-until">Until</label>
            <input id="away-until" type="date" value={awayUntil} onChange={(e) => setAwayUntil(e.target.value)} />
            <Button contract="CMP.away.save" primary onClick={onSaveAway}>
              Save
            </Button>
          </div>
        </section>
      ) : null}

      {show("sharing") && me && can("member.sharing_level").ok ? (
        <section aria-labelledby="team-share-h">
          <h2 id="team-share-h">Your email with the team</h2>
          <fieldset data-contract="SHARE.level">
            <legend className="wrap">What teammates see of your email with prospects</legend>
            {(
              [
                ["private", "Private"],
                ["subject_only", "Subject only"],
                ["shared", "Shared"],
              ] as Array<[SharingLevel, string]>
            ).map(([v, l]) => (
              <label key={v} className="field-inline">
                <input
                  type="radio"
                  name="share-level"
                  value={v}
                  checked={(pickedLevel ?? me.sharingLevel) === v}
                  onChange={() => {
                    setPickedLevel(v);
                    void report(setSharingLevel(db, ctx, { membershipId: me.id, level: v }), "Saved.").then(() => setPickedLevel(null));
                  }}
                />
                {l}
              </label>
            ))}
          </fieldset>
        </section>
      ) : null}

      {show("audit") && can("audit.export").ok ? (
        <section aria-labelledby="team-audit-h">
          <h2 id="team-audit-h">Audit log</h2>
          <p className="wrap">Every send, approval and change, as a file that opens safely in Google Sheets.</p>
          <button type="button" className="btn" data-contract="AUDIT.export" onClick={() => void onExport()}>
            Export audit log
          </button>
        </section>
      ) : null}

      {undo ? (
        <div className="toast" role="status">
          <span className="toast-message wrap">Removed {undo.m.label}. Undo within 10 seconds.</span>
          <Button contract="CMP.undo" onClick={() => void onUndo()}>
            Undo
          </Button>
        </div>
      ) : (
        <p className="status-line" role="status" aria-live="polite">
          {status}
        </p>
      )}
    </div>
  );
}
