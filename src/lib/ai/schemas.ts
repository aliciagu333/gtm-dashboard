/**
 * The structured-output schema registry (AGENTS §1, bugs AI-02/AI-11). Every request shape an
 * agent sends is registered here so CI can (a) keep strict-schema complexity under the API's
 * limits — optional <= 20 and anyOf <= 14 per request (AI-11) — and (b) ban reasoning-step
 * fields that spike reasoning_extraction refusals (AI-02). Agents' actual prompts are out of
 * scope (BP-07+); these are the shared output envelopes.
 */
import { QX_FIELD_SETS } from "../contracts/qx";

// Intentionally loose (properties/items/anyOf are `unknown`): the walkers narrow each node, and
// a loose shape lets tests pass dynamically-built `Record<string, unknown>` schemas (AI-02/11).
export interface JSONSchema {
  type?: string | string[];
  properties?: Record<string, unknown>;
  required?: string[];
  items?: unknown;
  anyOf?: unknown[];
  description?: string;
  enum?: unknown[];
  [k: string]: unknown;
}

export interface RequestShape {
  name: string;
  schema: JSONSchema;
}

function asSchema(v: unknown): JSONSchema {
  return (v && typeof v === "object" ? v : {}) as JSONSchema;
}

export const MAX_OPTIONAL = 20;
export const MAX_ANYOF = 14;

// The QX output envelope (AGENTS §1 QXOutput) and the agent-question shape (§3.13). Fields are
// marked required with explicit null sentinels instead of optional, to keep complexity low.
export const REQUEST_SHAPES: RequestShape[] = [
  {
    name: "qx_output",
    schema: {
      type: "object",
      required: ["url", "published_at", "company_domain", "source_type", "facts", "injection_suspected", "followable_urls"],
      properties: {
        url: { type: ["string", "null"] },
        published_at: { type: ["string", "null"] },
        company_domain: { type: ["string", "null"] },
        // QX input kinds (D161): the keys of QX_FIELD_SETS in src/lib/contracts/qx.ts.
        source_type: { type: "string", enum: Object.keys(QX_FIELD_SETS) },
        facts: {
          type: "array",
          items: {
            type: "object",
            required: ["field", "value", "quote"],
            properties: { field: { type: "string" }, value: { type: "string" }, quote: { type: "string" } },
          },
        },
        injection_suspected: { type: "boolean" },
        followable_urls: { type: "array", items: { type: "string" } },
      },
    },
  },
  {
    name: "agent_question",
    schema: {
      type: "object",
      required: ["question", "options", "safe_default", "unlocks"],
      properties: {
        question: { type: "string", description: "a short question for the founder" },
        options: { type: "array", items: { type: "string" } },
        safe_default: { type: "string", description: "the default applied on expiry; never a send" },
        unlocks: { type: "string" },
      },
    },
  },
  {
    // Agent 3's judge (BP-05a, AI-09): an array of {criterion, state, card_ids}, never a map.
    name: "researcher_criteria",
    schema: {
      type: "object",
      required: ["results"],
      properties: {
        results: {
          type: "array",
          items: {
            type: "object",
            required: ["criterion", "state", "card_ids"],
            properties: {
              criterion: { type: "integer" },
              state: { type: "string", enum: ["met", "not_met", "unknown"] },
              card_ids: { type: "array", items: { type: "string" } },
            },
          },
        },
      },
    },
  },
  {
    name: "research_plan",
    schema: { type: "object", required: ["queries"], properties: { queries: { type: "array", items: { type: "string" } } } },
  },
  {
    name: "verifier_judgment",
    schema: { type: "object", required: ["answer"], properties: { answer: { type: "string", enum: ["yes", "no", "cant_tell"] } } },
  },
  {
    name: "step0_pattern",
    schema: {
      type: "object",
      required: ["facts"],
      properties: { facts: { type: "array", items: { type: "object", required: ["text"], properties: { text: { type: "string" } } } } },
    },
  },
];

export interface Complexity {
  optional: number;
  anyOf: number;
  nullable: number;
}

function isNullable(s: JSONSchema): boolean {
  if (Array.isArray(s.type)) return s.type.includes("null");
  if (Array.isArray(s.anyOf)) return s.anyOf.some((b) => asSchema(b).type === "null");
  return false;
}

/** Totals of optional and anyOf/nullable fields across a schema tree (AI-11). */
export function schemaComplexity(schema: JSONSchema): Complexity {
  const acc: Complexity = { optional: 0, anyOf: 0, nullable: 0 };
  const walk = (s: JSONSchema): void => {
    if (!s || typeof s !== "object") return;
    if (Array.isArray(s.anyOf)) {
      acc.anyOf += s.anyOf.length;
      for (const b of s.anyOf) walk(asSchema(b));
    }
    if (s.properties) {
      const required = new Set(s.required ?? []);
      for (const [k, v] of Object.entries(s.properties)) {
        const child = asSchema(v);
        if (!required.has(k)) acc.optional += 1;
        if (isNullable(child)) acc.nullable += 1;
        walk(child);
      }
    }
    if (s.items) walk(asSchema(s.items));
  };
  walk(schema);
  return acc;
}

export function lintComplexity(shapes: RequestShape[] = REQUEST_SHAPES): string[] {
  const out: string[] = [];
  for (const shape of shapes) {
    const c = schemaComplexity(shape.schema);
    if (c.optional > MAX_OPTIONAL) out.push(`${shape.name}: ${c.optional} optional fields (max ${MAX_OPTIONAL})`);
    if (c.anyOf > MAX_ANYOF) out.push(`${shape.name}: ${c.anyOf} anyOf branches (max ${MAX_ANYOF})`);
  }
  return out;
}

const REASONING_STEP = /reason(ing)? step/i;

/** Flags any property name or description that would trigger a reasoning_extraction refusal (AI-02). */
export function lintReasoning(shapes: RequestShape[] = REQUEST_SHAPES): string[] {
  const out: string[] = [];
  const walk = (name: string, s: JSONSchema, path: string): void => {
    if (!s || typeof s !== "object") return;
    if (REASONING_STEP.test(path)) out.push(`${name}: property path matches reasoning-step: ${path}`);
    if (typeof s.description === "string" && REASONING_STEP.test(s.description)) out.push(`${name}: description matches reasoning-step at ${path}`);
    if (s.properties) for (const [k, v] of Object.entries(s.properties)) walk(name, asSchema(v), `${path}.${k}`);
    if (s.items) walk(name, asSchema(s.items), `${path}[]`);
    if (Array.isArray(s.anyOf)) for (const b of s.anyOf) walk(name, asSchema(b), path);
  };
  for (const shape of shapes) walk(shape.name, shape.schema, "");
  return out;
}
