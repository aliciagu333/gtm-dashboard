import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { missingPaths } from "../../tooling/checks/contract.mjs";
import { handle as anthropic } from "@/fakes/anthropic";
import { handle as gmail } from "@/fakes/gmail";
import { handle as drive } from "@/fakes/drive";
import { handle as signin } from "@/fakes/signin";

type Handler = (request: Record<string, unknown>) => unknown;
const fakes: Record<string, Handler> = {
  anthropic: anthropic as Handler,
  gmail: gmail as Handler,
  drive: drive as Handler,
  signin: signin as Handler,
};

const recordedDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "recorded",
);

interface RecordedCase {
  case: string;
  request: Record<string, unknown>;
  response: unknown;
}
interface RecordedFile {
  service: string;
  cases: RecordedCase[];
}

const files = readdirSync(recordedDir).filter((f) => f.endsWith(".json"));

describe("fakes reproduce recorded real responses (CC-36)", () => {
  for (const file of files) {
    const rec = JSON.parse(
      readFileSync(path.join(recordedDir, file), "utf8"),
    ) as RecordedFile;
    const fake = fakes[rec.service];
    it(`${rec.service} fake exists`, () => {
      expect(fake, `no fake for service ${rec.service}`).toBeTypeOf("function");
    });
    for (const c of rec.cases) {
      it(`${rec.service} reproduces "${c.case}"`, () => {
        const actual = fake(c.request);
        const missing = missingPaths(c.response, actual);
        expect(missing, `fake drifted from recorded ${rec.service}/${c.case}`).toEqual(
          [],
        );
      });
    }
  }
});
