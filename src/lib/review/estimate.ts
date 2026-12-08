/**
 * "today ~N min" (BP-24, F-S3-08): the items waiting times the founder's own median seconds per
 * review over their recent reviews; 45 seconds each before there is any history (our estimate).
 */
const DEFAULT_SECONDS = 45;

export function reviewEstimate(opts: { pending: number; recentSeconds: readonly number[] }): { minutes: number; label: string } {
  const xs = opts.recentSeconds.filter((s) => Number.isFinite(s) && s >= 0).sort((a, b) => a - b);
  const median = xs.length ? (xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2) : DEFAULT_SECONDS;
  const minutes = opts.pending <= 0 ? 0 : Math.max(1, Math.round((opts.pending * median) / 60));
  return { minutes, label: `today ~${minutes} min` };
}
