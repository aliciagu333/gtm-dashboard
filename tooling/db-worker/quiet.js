// A SQL error is already returned to the caller as an exception (the page gets it from the
// worker's reply and handles it), but PGlite's worker logs every one again with console.error
// (the Postgres DatabaseError object, name "error", or its "error: ..." log line). On the page
// that log never appeared, so a handled error (a probe, a rolled-back write) must not look like a
// page error in the console: the clean-page e2e checks fail on any console.error. Only these two
// shapes are dropped; every other console.error passes through.
const logError = console.error.bind(console);
console.error = (...args) => {
  const first = args[0];
  const sqlError = first && typeof first === "object" && first.name === "error" && typeof first.severity === "string";
  if (sqlError || (typeof first === "string" && /^error: /.test(first))) return;
  logError(...args);
};
