# DESIGN.md: The Estimator

Direction: **Ops Console** (Operate mode). A dense, quiet console. The estimate is always in view, and every number shows where it came from. Brief: `.impeccable/briefs/workspace.md`.

## Shell
- White left sidebar (236px) with a hairline right edge: brand mark, navigation in two groups (Work: Dashboard, Requests with an open-count badge, Estimate; Improve: Rules & accuracy), each link with a 18px stroke icon. The "Simulated data" pill and the EN|VI switch sit at the foot. Below 960px the sidebar becomes a sticky top bar with the navigation on its own scrolling row.
- Sticky top bar (56px, translucent white) over the content: breadcrumb with the page name, a search that jumps to Requests, and the one primary action, **New estimate**.
- One page, four views picked by the hash: `#dashboard` (default), `#log` (Requests), `#workspace` (Estimate, four steps), `#improve`.
- Requests can be shown as a **table** or a **board** (one column per status, cards with id, name, hours, age and a missing-info chip; Done shows the four latest). Cards can be dragged between columns; the status select on each card does the same from the keyboard. Dropping on Done opens the drawer on the actual-hours field. Clicking a request name or card opens the **detail drawer** on the right: status track, status and actual-hours controls, key figures, missing items, the client's text, and "Open in estimate".

## Colour
| Role | Value | Use |
|---|---|---|
| Ground | `#F4F5F7` | page background |
| Surface | `#FFFFFF` / `#F8F9FA` | sidebar, top bar, panels / board columns, quiet rows |
| Ink | `#1C1D21`, `#3A3C42`, muted `#62656E` | text |
| Line | `#E7E8EC`, strong `#D6D7DD`, control `#C9CAD2` | hairlines, inputs |
| Accent | `#5B5BD6`, ink `#4545B8`, soft `#EEEEFC` | primary actions, selection, focus, AI chip |
| Warn | `#8F5400` on `#FEF3DC` | unknown, assumed, cost going up |
| Error | `#C62A2F` on `#FDECEB` | invalid input, estimate too low |
| OK | `#1F7A4D` on `#E7F5ED` | within range, confirmations |

Colour carries meaning only. The accent never decorates.

## Type
- IBM Plex Sans (Google Fonts, Vietnamese subset included), one family, falling back to the system sans. 14px base, 12–13px for labels and tables, 14–16px for panel headings, 40px for the total. Tabular figures on the whole page.
- No display face, no monospace except the API key field.

## Components
- **Panel:** white, 1px line, 12px radius, a faint 1px shadow, a 52px header bar with the heading and at most one quiet action. Panels are never nested.
- **KPI card:** a 34px icon chip tinted by meaning (status colour, or indigo for accuracy), the label with its "?" explainer, the number, one line of plain-language context.
- **Status:** Estimated (indigo), Waiting on client (amber), In progress (blue), Done (green); shown as pills, dots, tinted selects and board columns.
- **Drawer:** 480px from the right with a dim backdrop; focus moves in, stays in, and returns on close (Escape, backdrop, Close).
- **Factor row:** label, source chip and help text on the left, the control and the "Unknown" checkbox on the right. Unknown rows get the quiet surface, and rows with an error turn red.
- **Source chip:** `AI` (indigo) when the value came from the AI reading, `Edited` (grey) once the user changes it.
- **Estimate:** the total with a delta chip ("+1.5h after the last change"), then the formula, the breakdown tables, assumptions and client questions. Save is pinned to the foot of the pane.
- **AI reading:** each factor is one item: name and value on a line, the quote and its check below. "Apply to form" stays pinned at the foot of the panel.
- **Buttons:** primary (indigo), ghost (outlined), quiet (text only). 32px, or 28px small.

## Motion
- 150–200ms ease-out on hover and focus.
- One authored moment: the total flashes indigo for 600ms when it changes.
- With reduced motion, everything is instant.

## Rules
- The "Simulated data" badge stays visible at every size.
- The quotes behind AI values, the assumptions and the rules version are never hidden to make the page cleaner.
- Keep the element ids used by `js/*.js`, and add new text to both languages in `js/i18n.js`.
