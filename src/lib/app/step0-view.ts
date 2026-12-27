/**
 * Step 0 on /setup (client-only, BP-05a): what the step shows, read before the screen paints,
 * and the CSV import reader that checks the founder's file in short slices (UI-68, SEC-32).
 * Loaded on demand with import() (UI-92).
 */
import type { Db } from "@/lib/db/open";
import type { CompanyStage } from "@/lib/contracts/stage-config";
import { readStep0 } from "@/lib/research/step0";
import { readyForPattern, type Customer, type CustomerKind, type ImportRows } from "@/lib/research/step0-rows";

export interface Step0View {
  stage: CompanyStage | null;
  /** Pre-seed: the saved hypothesis, so coming back shows it. */
  hypothesis: { customerType: string; problem: string; evidence: string; keepKillRule: string } | null;
  customers: Customer[];
  done: boolean;
  /** Enough customers for agent 16 to look for the shared facts. */
  ready: boolean;
}

export async function loadStep0View(db: Db, ws: string): Promise<Step0View> {
  const s = await readStep0(db, ws);
  const customers = s.payload.customers ?? [];
  return { stage: s.stage, hypothesis: s.payload.hypothesis ?? null, customers, done: s.done, ready: readyForPattern(s.stage, customers) };
}

type ParseOut = ImportRows | { refused: true; reason: string };

/** Give the page a turn (a new task, so input and paint run between slices). */
const pause = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** The file's bytes, one chunk per task: each chunk is read, decoded and split in its own short task. */
function sliced(source: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      await pause();
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

/**
 * Read and check a CSV in short slices on the page (SEC-32: no task over 200 ms; UI-68). A web
 * worker can't be used here: the bundler's worker loads its code with importScripts, which the
 * site's Trusted Types policy blocks inside a worker, and blob: workers are refused by
 * worker-src 'self' (D191). Streaming is kept: the file is never read whole into one string.
 */
export async function parseSliced(file: Blob | ReadableStream<Uint8Array>, kind: CustomerKind, existing: Customer[]): Promise<ParseOut> {
  const [{ parseCsv }, { importRowsOf }] = await Promise.all([import("@/lib/import/csv"), import("@/lib/research/step0-rows")]);
  const source: Blob | ReadableStream<Uint8Array> =
    file instanceof Blob ? ({ size: file.size, type: file.type, stream: () => sliced(file.stream()) } as unknown as Blob) : sliced(file);
  const parsed = await parseCsv(source);
  if (parsed.refused) return { refused: true, reason: parsed.reason };
  await pause();
  return importRowsOf(parsed, kind, existing, pause);
}
