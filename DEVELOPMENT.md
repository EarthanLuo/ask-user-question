# Developing ask-user-question

See [README.md](README.md) for operator behavior and [PHILOSOPHY.md](PHILOSOPHY.md) for design constraints. The test baseline is Pi 1.12.0, Node.js 22.24.0 and Windows 10. Pi loads TypeScript directly from `pi.extensions` in `package.json`. The three optional peers are host-provided. Do not bundle a second Pi runtime.

## Execution path

1. `index.ts` declares the TypeBox parameters and registers one sequential `model-only` tool. `src/guard.ts` rejects `PI_SUBAGENT_CHILD=1` before registration and at execution. Require both `mode === "tui"` and `hasUI === true`; RPC can have a UI but cannot mount this component. An in-process child bound in print mode also fails this gate.
2. `src/model.ts` owns `limits`, question normalization, selection projections and answer formatting. The declaration and runtime use the same bounds. Pi may coerce or reject arguments before execution; another extension may mutate them after validation. `normalizeParams` checks the actual input at use, copies only recognized fields and returns a complete list or a safe error. As in 0.1, extra option metadata is ignored. Labels must remain distinct after normalization, case folding and ignoring invisible formatting. Count Unicode code points before normalizing model text; do not silently truncate. Preserve newlines in operator text.
3. `src/state.ts` implements `startDialog` and `transition`. The state holds normalized questions, one selection per question, the optional note, a discriminated screen and optional validation feedback. An editor records its return page, not a second copy of the buffer. Changes copy just the affected selections and sets. Focus can move without selecting; single choice replaces the old answer and multi-select can combine labels and Other. Only `submit` produces a submitted outcome.
4. `src/dialog.ts` translates Pi input, owns a fresh `Editor` per edit, forwards focus, handles abort and invalidates the frame cache. Pi clears a submitted buffer before calling `onSubmit`; restore rejected edits. The adapter ignores explicit key-repeat events for confirmation; terminals that send two indistinguishable Enter presses cannot be debounced reliably. `src/render.ts` projects state, editor lines and dimensions into a frame. Scrolling is a view concern. A hidden focus must be brought back before activation. Reserve a cursor cell plus two text cells for Pi's editor even during an extreme resize, then clip to the actual width.
5. `src/types.ts` separates draft, dialog outcome and durable details. `src/result.ts` constructs results by outcome; there is no partial answer builder on cancellation. `src/tool-view.ts` handles untrusted, partial and older records. The call header is a preview, not evidence that execution succeeded.

The component drops its editor, selections, cached lines and abort listener on close or disposal. Completion is single-use. The adapter checks interruption before opening and after awaiting the UI, and disposes a component even on a failed mount. There are no session entries, files, context hooks, model calls or workers owned by this extension. A session reload starts a new extension instance, never a dialog.

## Durable result contract

Pair the assistant call `id` with Pi's `toolResult.toolCallId` **on the active branch**. Use the original inputs for the questions asked and the result for the decision. Do not match by proximity, add another call ID or invoke a handler to fill gaps. A missing result is unknown. Pi can reject malformed arguments before `execute`; such a host error need not have extension details.

| `details.outcome` | `cancelled` | Additional evidence | Model-facing content |
|---|---|---|---|
| `submitted` | false | One `answers` entry per question, optional `note` | Questions, selected values and submitted note |
| `cancelled` | true | `answers: []`, `reason: "aborted"` only for interruption | Cancellation or interruption, no decisions |
| `chat` | true | `answers: []`, `chat: true` | Request to discuss instead |
| `error` | false | `answers: []`, safe `error`, tool `isError: true` | Public failure message |

`questions` contains bounded normalized **model input**, not user selections. Failures return an empty question list. An answer has `header`, `question`, `values`, `optionIndices` and `wasCustom`. Labels are in display order; indices are one-based. A custom value is last and has no index. Do not parse comma-separated summary text to recover selections. Only a submitted decision can include a note. Historical 0.1 records have no `outcome`: check failure and cancellation/chat before looking at any answers. Their stored drafts must never be shown or treated as submissions. No automatic history migration or deletion occurs.

For a metadata-only inspector, allowlist call ID, status, question count, submitted answer count and error flag. Do not dump arguments, `details`, notes or raw diagnostics. Never capture key traces or draft snapshots for reproduction.

## Simulate a decision without a TUI

From this source checkout, use the pure modules, not `index.ts`, the registered tool or an editor. `structuredClone` preserves the zero-based `Set` in the draft; JSON serialization does not. Example for Node with TypeScript stripping:

```ts
import { normalizeQuestions } from "./src/model.ts";
import { startDialog, transition } from "./src/state.ts";

const parsed = normalizeQuestions([{ question: "Format?", options: [{ label: "PDF" }] }]);
if (!parsed.questions) throw new Error(parsed.error);
const before = startDialog(parsed.questions);
const simulated = transition(structuredClone(before), "enter");
// simulated.outcome === "submitted", optionIndices: [1]. The original draft is still empty.
```

For a sequence, step only while `!("outcome" in current)`. Actions are `up`, `down`, `previous`, `next`, `enter`, `space`, `escape`, `note` or `{ save: string }` for an open editor. Use synthetic inputs or copies of known, authorized state. This simulates the current rules, not what a historical user typed. Unknown pre-state or missing actions mean that exact historical reproduction is unsupported. There is no Inspector dependency or live replay endpoint.

## Verify

```sh
npm test
# Optional: run the same entry-point tests against installed peers instead of stubs.
PI_MODULES="<absolute path to the Pi installation's node_modules>" npm test
# Use the installed JS bin entry, not the pi shell launcher.
npm run test:pi -- "<pi-coding-agent package>/dist/bundle/cli.js"
# Optional native terminal using an existing node-pty installation:
PI_SMOKE_PTY="<absolute path to node-pty>" npm run test:pi -- "<pi-coding-agent package>/dist/bundle/cli.js"
```

- `test/model.test.ts` and `test/state.test.ts` cover the original model checks, input boundaries, transitions, pure simulation, answer order and negative exits.
- `test/extension.test.ts` goes through the registered tool, including editor input, historic rendering, bad parameters, abort races, failed mount, narrow layouts and child isolation. It uses `node:module` resolution hooks with `test/pi-stub.ts` unless `PI_MODULES` is set. Run the installed-peer variant for actual grapheme widths, key parsing, paste expansion and focus markers.
- `test/pi-smoke.mjs` runs the real interactive CLI with the checkout registered as a local package. It uses an isolated agent directory, no inherited account settings, a synthetic loopback provider and either pipe-backed terminal I/O or a native PTY. It checks 32 → 100 columns, review with gaps and edits, multi-select, Other, notes, cancellation, Chat, `/reload`, single submission and duplicate-label failure. It pairs five calls with persisted JSONL results, scans for discarded markers and checks ten outgoing requests. Artifacts are left under ignored `test/.pi-smoke-*` directories for inspection. Never point the fixture at a real account or existing session.

To type-check without local installs, set `PI_MODULES` as above and use TypeScript 5.9:

```sh
tsc --noEmit --moduleResolution bundler --module esnext --baseUrl "$PI_MODULES" --typeRoots "$PI_MODULES/@types"
```

Before shipping, review the actual diff, check `npm pack --dry-run`, update the changelog and verify a fresh installation separately. A host smoke does not prove physical IME placement, live provider behavior, every terminal or cross-machine recovery.
