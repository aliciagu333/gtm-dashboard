/**
 * Undo framework (F-X-04). A reversible action is performed through the controller, which
 * records it in the activity log and writes an audit row (BP-01a). Undo restores the
 * previous state; an irreversible action (already sent) cannot be undone and nothing
 * changes. The activity log shows the caller's visible actions, newest first.
 */
export interface UndoableAction {
  action: string;
  subject?: string;
  apply: () => void | Promise<void>;
  revert: () => void | Promise<void>;
  /** Defaults to true. An already-irreversible action (e.g. a send) sets this false. */
  reversible?: boolean;
}

export interface ActivityEntry {
  seq: number;
  action: string;
  subject?: string;
  atMs: number;
  undone: boolean;
}

export interface UndoOptions {
  nowMs: () => number;
  writeAudit: (row: { action: string; subject?: string; atMs: number }) => void | Promise<void>;
  onChange?: () => void;
}

export class UndoController {
  private readonly opts: UndoOptions;
  private seq = 0;
  private entries: ActivityEntry[] = [];
  private last: UndoableAction | null = null;

  constructor(opts: UndoOptions) {
    this.opts = opts;
  }

  private async record(action: string, subject: string | undefined, undone: boolean): Promise<void> {
    const atMs = this.opts.nowMs();
    this.entries.unshift({ seq: ++this.seq, action, subject, atMs, undone });
    await this.opts.writeAudit({ action, subject, atMs });
    this.opts.onChange?.();
  }

  async perform(a: UndoableAction): Promise<void> {
    await a.apply();
    await this.record(a.action, a.subject, false);
    this.last = a.reversible === false ? null : a;
  }

  canUndo(): boolean {
    return this.last !== null;
  }

  async undo(): Promise<boolean> {
    const a = this.last;
    if (!a) return false; // too late / irreversible: no change
    await a.revert();
    this.last = null;
    await this.record("undo", a.subject, true);
    return true;
  }

  activity(): ActivityEntry[] {
    return [...this.entries];
  }
}
