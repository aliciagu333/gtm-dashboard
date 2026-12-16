/** CC-13: the deck's states matrix, each covered by the deck's tests and screens. */
export const DECK_STATES = ["empty", "loading", "error", "full", "320px", "one", "thirty", "gone_while_open"] as const;
export type DeckState = (typeof DECK_STATES)[number];
