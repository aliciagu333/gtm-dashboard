// DB-103: the database exposes a "local is empty or older than the latest backup" check (BP-01b uses it).
import { describe, it, expect } from "vitest";
import { localIsStaleVersusBackup } from "../../src/lib/db/backup-staleness";

describe("DB-103 local-vs-backup staleness", () => {
  it("is stale when local is empty or behind the backup, fresh when equal or ahead", () => {
    expect(localIsStaleVersusBackup({ localEmpty: true, localChangeCounter: 0, backupChangeCounter: 5 })).toBe(true);
    expect(localIsStaleVersusBackup({ localEmpty: false, localChangeCounter: 3, backupChangeCounter: 5 })).toBe(true);
    expect(localIsStaleVersusBackup({ localEmpty: false, localChangeCounter: 5, backupChangeCounter: 5 })).toBe(false);
    expect(localIsStaleVersusBackup({ localEmpty: false, localChangeCounter: 7, backupChangeCounter: 5 })).toBe(false);
    // No backup yet: local is never "stale".
    expect(localIsStaleVersusBackup({ localEmpty: false, localChangeCounter: 2, backupChangeCounter: null })).toBe(false);
  });
});
