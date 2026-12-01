# Placeholder style (design tokens)
> Purpose: one source of colors, fonts, spacing, radii, shadows and motion for the build · Load: warm · Updated: 2026-12-01 · Decision: D88 · File: docs/design/tokens.css

## Why this exists
Visual design is deferred to right before public launch (D85). Until then, every screen uses only the variables in `tokens.css`. The launch design pass then changes that one file, and the whole dashboard updates.

## Where the look comes from
On 2026-12-01 Alicia asked to use the look of a public marketing site she likes. I measured that site's styles in the browser and kept the *feel*:
- white and light-grey surfaces
- near-black text
- one electric-blue accent
- monospace uppercase labels and square buttons
- tight headings, 4–6px card corners, subtle shadows

**Not copied:** that company's name, logo, images, illustrations, ASCII art, or its licensed headline font. The repo is public, so the dashboard must not look like another company's product or name it (standing rule). Their headline font is a paid typeface. We use **Geist** instead (D94; Inter was the first placeholder). Their label font, **JetBrains Mono**, is open-licensed (OFL), so we use it directly. Before launch, the founder may buy a typeface licence and change `--font-sans`.

## The rules for builders (copied into every build prompt)
1. Use only `tokens.css` variables or the shadcn/ui components themed by them. No hex codes, px font sizes or ad-hoc shadows in components.
2. One accent. Blue (`--primary`) is only for the main action on a screen, links, focus and selection. A screen has at most one filled blue button.
3. Status colors keep their meaning everywhere: green = done or healthy, amber = needs attention, red = blocked, error or stopped. Always pair the color with a word or icon. Color is never the only signal (WCAG 1.4.1).
4. Fonts and labels:
   - Labels, chips, buttons, table headers and numbers use `--font-mono`. Labels and buttons are uppercase with `--tracking-label`. Numbers use `.num` (tabular figures).
   - Body text and headings use `--font-sans` (Geist). Headings 24px and up use `--tracking-tight`. Big numbers use Geist 400 with −0.05em tracking.
   - No serif and no italic type anywhere (Alicia, M50).
5. Spacing is on the 4px grid (`--space-*`): 8–16px inside cards, 24–32px between sections, 64–96px only on the setup screens.
6. Buttons and corners: buttons are square (`--radius-none`), 40px tall, mono and uppercase. Cards use 6px corners, inputs and chips 4px, dialogs 12px, status dots are full circles.
7. Text colors:
   - `--muted-foreground` for secondary text.
   - `--ink-500` only on white backgrounds.
   - `--ink-300` and `--green-fill` are never used for text.
8. Dark mode comes from `.dark` and follows the system setting. Motion honours reduced-motion.
9. Words follow docs/design/UI_COPY.md v2 (D89, D90). Text is in three layers: glance, decide and details.
   - **ⓘ definitions:** `.info` and `.info-panel`.
   - **Show sequence / All 10 criteria:** `.disclosure`.
   - **Source chips:** `.src-chip`.
   - **Decision and Evidence labels:** `.section-label`.
10. **Hierarchy (D92):**
   - The page title is 400 weight. Section headings (18px), card titles (24px), the Decision sentence and 1–2 key words per fact are `--weight-semibold`.
   - Section headings sit outside cards, so a scan down the page hits only headings.
   - The Decision sits in a calm, light, rounded panel (#f6f7fb, soft border, no texture). Blue appears only in the arrow, the avatar initials and Approve. Never use a dark panel for decisions (Alicia, M52); the tone is calm and trustworthy, like Notion's soft callouts.
   - **No thick left-edge bars anywhere** (Alicia, M48). To make something stand out, use a full tinted box, a round icon badge, a small pill ("Do first"), or a full 1px colored border.

> D99 accessibility fixes: tertiary text is `--ink-500` #68696e (≥5:1 on white, smoke, the decision panel and amber tint); never lower text opacity; focus is a solid 2px blue outline with 2px offset on every control (the old 3px translucent ring was 1.83:1). D88's Inter is superseded by Geist (D94).

## Contrast check (WCAG 2.2 AA, 4.5:1 for text)
| Pair | Ratio | Use |
|---|---|---|
| Blue #1201ff on white | 8.5 | Primary buttons, links |
| White on blue | 8.5 | Button text |
| #5c5c5c on smoke #f6f6f6 | 6.2 | Secondary text |
| #68696e on white / smoke | ≥5.0 | Tertiary text (D99; replaced #6b7280) |
| #999999 on white | 2.85 | Not for text |
| Success #1f7a00 on white | 5.5 | Success text (the site's lime #2cae00 is 2.9 and fails, so it is used as a fill only) |
| Warning #b45309 / danger #dc2626 on white | 5.0 / 4.8 | Status text |
| Dark: #ededed / #a1a1aa / #8b80ff on #0a0a0a | 16.9 / 7.7 / 6.3 | Dark-mode text and accent |

## Measured from the source site (for reference)
| Area | Values |
|---|---|
| Surfaces | #ffffff, #f6f6f6 |
| Text | #000, #6b7280, #999 |
| Borders | #e4e4e4, #d9d9d9 |
| Accent | #1201ff |
| Green | #55ff00 / #2cae00 |
| Danger, warning | #dc2626, #b45309 |
| Fonts | Headline at 45px/1.1, weight 400, tracking −0.04em. Mono labels at 9–14px, uppercase, 0.08em tracking |
| Buttons | Square, mono 14px/500, padding 12×24, ~41px tall |
| Corners | 4–6px on cards |
| Shadow | 0 1px 3px rgba(0,0,0,.1) |
| Spacing | Gaps of 8, 12 and 16; section gaps of 64 and 96 |
| Widths | Content up to 1300px, reading up to 760px |
| Motion | cubic-bezier(.2,.8,.2,1), 120ms and 240ms |

## What the launch design pass decides later (D85)
- Brand name and logo
- Final typeface and licence
- Illustration style
- Whether the accent stays blue
- Chart palette (with the dataviz method)
- Hi-fi screens and prototype polish
