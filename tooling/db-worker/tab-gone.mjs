// PGlite 0.5.16's worker can freeze the database for every open tab (D276): a tab that reloads or
// closes while it waits for the query lock is given the lock after it is gone, and nobody is left
// to release it. Its own clean-up only releases a lock the tab already held. This patch makes a
// gone tab's turn pass at once. The text must match exactly, so a PGlite upgrade that changes it
// fails the build instead of silently bringing the freeze back.
const EDITS = [
  ["return N(o).then(()=>{r&&n.exec(\"ROLLBACK\"),e?.(),r?.()}),{", "let gone=!1;return N(o).then(()=>{gone=!0;r&&n.exec(\"ROLLBACK\"),e?.(),r?.()}),{"],
  ["n._runExclusiveQuery(()=>new Promise(a=>{e=a,s()}))", "n._runExclusiveQuery(()=>gone?Promise.resolve(s()):new Promise(a=>{e=a,s()}))"],
  ["n._runExclusiveTransaction(()=>new Promise(a=>{r=a,s()}))", "n._runExclusiveTransaction(()=>gone?Promise.resolve(s()):new Promise(a=>{r=a,s()}))"],
];

export function releaseGoneTabs(source) {
  let out = source;
  for (const [from, to] of EDITS) {
    if (out.split(from).length !== 2) throw new Error(`copy-db-worker: PGlite's worker changed; check the tab-gone patch (D276): ${from.slice(0, 40)}`);
    out = out.replace(from, () => to);
  }
  return out;
}
