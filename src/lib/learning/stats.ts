/**
 * Learning statistics (LEARNING §3, F-S7-03, F-S7-05). Beta-Binomial with a weak benchmark prior
 * (20–30 pseudo-trials); the posterior mean and a 90% range; P(B > A) by numeric integration
 * (deterministic, no random draws); display tiers; the three comparison words; and the evidence
 * labels Too early / Directional / Lesson. Pure functions only.
 */

export interface Prior {
  a: number;
  b: number;
}

/** Benchmark priors at weak strength (LEARNING §3: positive reply Beta(1, 29)). */
export const PRIORS: Record<string, Prior> = {
  positive_reply: { a: 1, b: 29 },
  meetings_per_100: { a: 1, b: 29 },
  commitment: { a: 3, b: 17 },
  held_to_qualified: { a: 8, b: 12 },
  qualified_to_won: { a: 4, b: 16 },
  default: { a: 1, b: 19 },
};

export type DisplayTier = "too_early" | "range" | "percent";
export type EvidenceLabel = "too_early" | "directional" | "lesson";

export interface PosteriorSummary {
  n: number;
  events: number;
  mean: number;
  low90: number;
  high90: number;
  display: { tier: DisplayTier; text: string };
}

// ---------- Beta distribution helpers ----------
function logGamma(x: number): number {
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const xx = x - 1;
  let s = c[0];
  for (let i = 1; i < g + 2; i++) s += c[i] / (xx + i);
  const t = xx + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (xx + 0.5) * Math.log(t) - t + Math.log(s);
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 300;
  const EPS = 3e-14;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a, b): the Beta(a, b) CDF at x. */
export function betaCdf(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const lbt = logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x);
  const bt = Math.exp(lbt);
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

function betaQuantile(p: number, a: number, b: number): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (betaCdf(mid, a, b) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function betaPdf(x: number, a: number, b: number): number {
  if (x <= 0 || x >= 1) return 0;
  return Math.exp((a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x) - (logGamma(a) + logGamma(b) - logGamma(a + b)));
}

// ---------- display ----------
function pct(x: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: x < 0.1 ? 1 : 0 }).format(x);
}

/** "4 of 118" with the founder's locale (UI-70: explicit locale, never the default). */
export function countOf(events: number, n: number, locale = "en-US"): string {
  const f = new Intl.NumberFormat(locale);
  return `${f.format(events)} of ${f.format(n)}`;
}

/** F-S7-03: n < 20 or < 5 events → too early; 20–99 → range; ≥ 100 → % with range. */
export function displayTier(n: number, events: number): DisplayTier {
  if (n < 20 || events < 5) return "too_early";
  if (n < 100) return "range";
  return "percent";
}

export function posteriorSummary(input: { trials: number; events: number; prior?: Prior; locale?: string }): PosteriorSummary {
  const n = Math.max(0, Math.floor(input.trials));
  const events = Math.min(n, Math.max(0, Math.floor(input.events)));
  const prior = input.prior ?? PRIORS.default;
  const a = prior.a + events;
  const b = prior.b + (n - events);
  const mean = a / (a + b);
  const low90 = betaQuantile(0.05, a, b);
  const high90 = betaQuantile(0.95, a, b);
  const locale = input.locale ?? "en-US";
  const tier = displayTier(n, events);
  const counts = countOf(events, n, locale);
  const text =
    tier === "too_early"
      ? `${counts} · Too early to tell`
      : tier === "range"
        ? `${counts} · likely ${pct(low90, locale)} to ${pct(high90, locale)}`
        : `${pct(mean, locale)} (${counts}, likely ${pct(low90, locale)} to ${pct(high90, locale)})`;
  return { n, events, mean, low90, high90, display: { tier, text } };
}

/** P(B > A) for two Beta-Binomial arms, by integration on a fine grid. */
export function probBetter(
  a: { trials: number; events: number },
  b: { trials: number; events: number },
  prior: Prior = PRIORS.default,
): number {
  const aa = prior.a + a.events;
  const ab = prior.b + (a.trials - a.events);
  const ba = prior.a + b.events;
  const bb = prior.b + (b.trials - b.events);
  const N = 2000;
  let s = 0;
  for (let i = 0; i < N; i++) {
    const x = (i + 0.5) / N;
    s += betaPdf(x, ba, bb) * betaCdf(x, aa, ab);
  }
  return Math.min(1, Math.max(0, s / N));
}

/** The three comparison states (LEARNING §3). */
export function compareWord(pBetter: number): "ahead" | "no clear difference" | "behind" {
  if (pBetter >= 0.9) return "ahead";
  if (pBetter <= 0.1) return "behind";
  return "no clear difference";
}

/** F-S7-05: below P 0.90 or 40 per arm = too early; P ≥ 0.95 pre-registered or replicated = lesson. */
export function lessonLabel(e: { probBetter: number; perArmMin: number; preRegistered: boolean; replicated: boolean }): EvidenceLabel {
  if (e.probBetter < 0.9 || e.perArmMin < 40) return "too_early";
  if (e.probBetter >= 0.95 && (e.preRegistered || e.replicated)) return "lesson";
  return "directional";
}

export const LABEL_WORDS: Record<EvidenceLabel, string> = {
  too_early: "Too early to tell",
  directional: "Directional",
  lesson: "Lesson",
};
