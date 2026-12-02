-- A migration that has already been "applied" (recorded in manifest.json).
-- VIOLATION (CC-24): its body no longer matches the recorded hash, i.e. it was
-- edited after apply. The append-only checker must flag the mismatch.
CREATE TABLE people (id TEXT PRIMARY KEY, email TEXT NOT NULL);
-- edited-after-apply: this line was added later
ALTER TABLE people ADD COLUMN sneaky TEXT;
