// UI-35 re-test for BP-08: deck actions render disabled until hydrated (data-hydrated on body), so
// an early click is never a silent no-op.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type FC } from "react";
import { DeckCard } from "@/components/queue/DeckCard";

describe("UI-35 no silent no-op before hydration", () => {
  it("server-rendered action buttons are disabled", () => {
    const html = renderToStaticMarkup(createElement(DeckCard as unknown as FC<Record<string, unknown>>, { card: { id: "d1", version: 1, kind: "draft", title: "x", statusWords: "Needs review" } }));
    const buttons = html.match(/<button[^>]*>/g) ?? [];
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) expect(b).toMatch(/disabled/);
  });
});
