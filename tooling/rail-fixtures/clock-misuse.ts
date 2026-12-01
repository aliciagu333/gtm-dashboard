// VIOLATION (CC-25): reading time directly instead of through src/lib/clock.
export function stampA(): number {
  return Date.now();
}
export function stampB(): Date {
  return new Date();
}
