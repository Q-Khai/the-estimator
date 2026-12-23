# DESIGN.md: The Estimator

Direction: **Ops Console** (Operate mode). A dense, quiet console. The estimate is always in view, and every number shows where it came from. Brief: `.impeccable/briefs/workspace.md`.

## Shell
- Graphite left rail (224px): brand and tagline, navigation (Workspace, Estimate log, Rules), the "Simulated data" badge and the EN|VI switch. Below 960px it becomes a sticky top bar with the navigation on its own row.
- One page with three views picked by the hash: `#workspace`, `#log`, `#improve`. "View in log" links and "Open" from the log switch views.
- Workspace: three panes at 1360px and wider (request and AI reading, scope factors, estimate); two at 960–1360px (the estimate stays sticky on the right); one column below that.

## Colour
| Role | Value | Use |
|---|---|---|
| Rail | `#16181D` | navigation shell only |
| Ground | `#F7F7F8` | page background |
| Surface | `#FFFFFF` / `#FAFAFB` | panels / quiet rows, disabled |
| Ink | `#1C1D21`, `#3A3C42`, muted `#62656E` | text |
| Line | `#E4E4E8`, strong `#D3D4DA`, control `#C9CAD2` | hairlines, inputs |
| Accent | `#5B5BD6`, ink `#4545B8`, soft `#EEEEFC` | primary actions, selection, focus, AI chip |
| Warn | `#8F5400` on `#FEF3DC` | unknown, assumed, cost going up |
| Error | `#C62A2F` on `#FDECEB` | invalid input, estimate too low |
| OK | `#1F7A4D` on `#E7F5ED` | within range, confirmations |

Colour carries meaning only. The accent never decorates.

## Type
- System UI sans, one family. 14px base, 12–13px for labels and tables, 14–16px for panel headings, 40px for the total. Tabular figures on the whole page.
- No display face, no monospace except the API key field.

## Components
- **Panel:** white, 1px line, 8px radius, a 44px header bar with the heading and at most one quiet action. Panels are never nested.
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
