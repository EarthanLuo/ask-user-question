# Design Philosophy

> **A fast, keyboard-first decision dialog that turns ambiguity into a small set of clear choices; the model asks, the user answers, and nothing is invented in between.**

## Core principles

### 1. Ask only what needs a human decision

The tool exists for decisions the model should not guess: requirements clarification, meaningful trade-offs and explicit user preferences.

- Keep questions short and concrete.
- Prefer 1–4 questions with 1–8 clear options.
- Descriptions explain consequences, not restate labels.
- The UI never answers on the user's behalf and never auto-submits an empty required answer.

### 2. One normalized model drives everything

Question validation, selection state, answer building, rendering and result formatting share the same data model.

- Normalize input once: trim text, sanitize control characters, bound lengths and reject duplicates.
- Keep selection and editor state in a small deterministic state machine.
- Rendering is a pure projection of that state; no duplicated answer logic between UI and tool result.

### 3. Keyboard-first and explicit

Every action is reachable without a mouse and has an unambiguous outcome.

- `↑/↓` (and `j/k`) navigate; `Space` toggles multi-select; `Enter` confirms.
- `Tab`/`Shift+Tab` move between questions and the review tab.
- `Esc` cancels; `Other` opens free text; `Chat about this` escapes to conversation.
- Multi-question flows review answers before submit; submitting with gaps jumps to the first unanswered question.
- Every dialog advertises its keys in one compact hint line.

### 4. Small, bounded, fail-closed

- Questions: 1–4. Options per question: 1–8.
- Empty questions, empty labels, duplicate labels and oversized text fail validation before the dialog opens.
- The tool returns structured `details` for every outcome: answers, cancelled, chat, note or error.
- Cancellation and "chat about this" are explicit outcomes, not blank answers.

### 5. UI is restrained and readable

Beauty should improve comprehension, not add noise.

- Clear hierarchy: title, progress/tabs, question, options, descriptions, footer hints.
- One accent color for focus, success for completion, warning for missing input, muted for secondary text.
- Safe wrapping and truncation at every width; no line ever exceeds the terminal width.
- Cache rendered lines until state or width changes; update only when state changes.
- No timers, background work, external storage or hidden global state.

### 6. Main visible session only

A user dialog belongs to the visible operator session, never to an invisible child agent.

- Require `ctx.mode === "tui"` and a UI-capable context; other modes fail with a clear message.
- Child/subagent processes do not register or open the dialog.
- If no dialog can be shown, return an actionable error telling the model to proceed with judgment or ask in plain text.
