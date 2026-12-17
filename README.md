# ask-user-question

Keyboard-first structured question dialog extension for Pi. See [PHILOSOPHY.md](PHILOSOPHY.md) for the design principles.

## Features

- `AskUserQuestion` tool for 1–4 structured questions, each with 1–8 options and optional descriptions
- single-select and multi-select questions
- custom `Other` answer editor, optional review note, and `Chat about this` escape
- tabbed navigation and review/submit step for multi-question flows
- submitting with missing answers jumps straight to the first unanswered question
- width-safe rendering with state/width cache and live re-render
- fail-closed validation with bounded question/option/text lengths
- main visible TUI session only; child processes and non-TUI modes are rejected

## Keys

| Key | Action |
|---|---|
| `↑`/`↓` or `k`/`j` | Move selection |
| `Enter` | Select / confirm / submit |
| `Space` | Toggle multi-select option |
| `Tab` / `Shift+Tab` or `←`/`→` | Switch questions / review tab |
| `n` | Add or edit note on the review tab |
| `Esc` | Go back from editor / cancel dialog |

## Files

| File | Responsibility |
|---|---|
| `index.ts` | tool schema, execution, result rendering and child/main guard |
| `src/model.ts` | question normalization, pure selection/answer helpers |
| `src/dialog.ts` | interactive TUI dialog component |
| `src/types.ts` | shared types |
| `src/guard.ts` | main-session and child-process guards |
| `PHILOSOPHY.md` | design principles |

## Test

```bash
node --experimental-strip-types --test test/*.test.ts
```
