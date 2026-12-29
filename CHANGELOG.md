# Changelog

## [0.2.0]

### Fixed

- Cancelling or choosing **Chat about this** discards selections, custom answers and notes before Pi receives the result. Old cancelled records no longer expose those drafts through the renderer. Existing session files are not rewritten.
- Rejected edits remain editable. Leaving an editor preserves the previous saved draft. Undo and paste state no longer cross fields.
- A cancelled run cannot accept late input. Unavailable or failed dialogs report a tool error rather than an answer. Child checks now run at registration and execution.

### Changed

- **Caller compatibility:** `AskUserQuestion` now uses Pi's `model-only` exposure. Other tools and codemode cannot invoke it indirectly. Keep using direct model calls in the main interactive TUI.
- **Input compatibility:** enforce the advertised question and option bounds and reject headers over 20 characters instead of clipping them. Custom answers and notes are limited to 2,000 Unicode code points each. Empty, invisible-only and duplicate choice labels are invalid.
- Added `details.outcome` (`submitted`, `cancelled`, `chat`, `error`) alongside the existing fields. Chat keeps `cancelled: true` and `chat: true`. Non-submissions always have an empty `answers` array and no note.
- Review shows missing answers and returns to the first gap. Multi-select Other returns to the option list so Enter can confirm. Long content supports paging, narrow terminals show the active tab, and editors propagate focus for IMEs.
- Decision transitions can be simulated on copied state without invoking Pi. Added registered-tool tests and an isolated interactive CLI smoke covering persisted records and outgoing model requests.

## [0.1.0]

- Initial keyboard-first tool with single- and multi-select questions, Other, review notes and a Chat exit.
