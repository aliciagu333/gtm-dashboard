// UI-34 re-test for BP-08 (the full screen proof): deck cards are not buttons; the action row is
// separate, so clicking a verdict never navigates. The e2e asserts it on the real deck.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type FC } from "react";
import { DeckCard } from "@/components/queue/DeckCard";

describe("UI-34 deck card structure", () => {
  it("the card is an article, not a button or link, and holds a separate action row", () => {
    const html = renderToStaticMarkup(createElement(DeckCard as unknown as FC<Record<string, unknown>>, { card: { id: "d1", version: 1, kind: "draft", title: "Brightwell Freight", statusWords: "Needs review" } }));
    expect(html).toMatch(/^<article/);
    expect(html).not.toMatch(/^<(button|a)\b/);
    expect(html).toMatch(/role="group"[^>]*aria-label="[^"]*actions/i);
  });
});
