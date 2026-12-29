# Design philosophy

**The model poses a decision. The operator owns the answer. A draft is not an answer.**

## 1. Ask only for decisions

Use the tool for genuine trade-offs, preferences and missing requirements. A short label names the choice; a description explains its consequences. An option marked “Recommended” has no special authority. There is no workflow engine, confirmation service, settings menu or extra command.

## 2. One invocation owns its draft

Questions are normalized once at execution. Each dialog starts empty. It owns its selections, optional note and current page. A fresh Pi editor owns only the current unsaved buffer, including undo and paste state. Esc inside the editor discards that buffer, not the previous answer. Nothing is reconstructed from history, switched across branches or resumed after reload.

## 3. One transition for every decision

Keyboard actions become semantic actions before they change the draft. Selection, review, replacement, validation and exit rules belong to a pure transition. The UI and result builder share the same ordering of option labels and custom text. A cursor is not a selection. The renderer must never commit a change.

## 4. Only the visible operator can answer

Expose one sequential, model-only tool. Do not register it in a flagged child process. Check the child flag, TUI mode and UI availability again when called. No nested tool or hidden worker should summon a decision dialog. These checks are not an OS sandbox: other trusted extensions run in the same process.

## 5. Keep the shortest explicit path

A single question needs one explicit confirmation, not a second review screen. Multi-select requires at least one choice and never selects the focused option implicitly. Multiple questions use one review with editable answers, visible gaps and an optional note. A missing answer takes the operator to the gap. No automatic submission or invented default.

## 6. Prefer privacy to historical replay

Treat Pi's `details` as durable, even when collapsed. Only submission may carry answers or a note. Cancellation and Chat are separate terminal values that cannot hold a partial submission. Never send draft updates, discarded edits, key traces or raw exceptions to Pi. Inspect existing call/result records by ID, not a second log. Simulate on copies of known inputs only; the path through an old dialog is deliberately unknowable.

## 7. Make the outcome visible

The tool summary, expanded view and model message describe the same outcome. An unavailable dialog is a failure, not a cancellation. An interrupted call is not a user choice. The review shows unanswered questions instead of hiding them. Keep the active tab, focused choice and available keys legible; paginate long content, use terminal column widths and propagate editor focus for IMEs.

## 8. Own the lifetime, not the terminal

Use Pi's component, editor, theme and keybinding APIs. Release the dialog's editor, cached lines and abort listener on completion or disposal. Ignore late input. No timers, polling, network calls, disk writes or background jobs in the extension.

## 9. Prove the negative path

For every new exit or input path, verify both what the user sees and what must not escape. Test at the transition, registered tool and real Pi boundaries. Inspect persisted session entries and outgoing synthetic provider requests; a clean-looking screen alone cannot detect a leaked draft. Keep the tool usable and testable without an inspector or any other extension.
