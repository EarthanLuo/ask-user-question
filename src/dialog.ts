import type { Theme } from "@earendil-works/pi-coding-agent";
import { Editor, isKeyRepeat, Key, type Keybinding, type KeybindingsManager, matchesKey, type TUI } from "@earendil-works/pi-tui";
import { type Frame, renderDialog } from "./render.ts";
import { type Action, type DialogState, editorText, startDialog, transition } from "./state.ts";
import type { DialogOutcome, NormalizedQuestion } from "./types.ts";

function keyAction(data: string, keys: KeybindingsManager): Action | undefined {
	if (keys.matches(data, "tui.select.up") || data === "k") return "up";
	if (keys.matches(data, "tui.select.down") || data === "j") return "down";
	if (keys.matches(data, "tui.select.confirm")) return "enter";
	if (matchesKey(data, Key.space)) return "space";
	if (keys.matches(data, "tui.input.tab") || matchesKey(data, Key.right)) return "next";
	if (matchesKey(data, Key.shift("tab")) || matchesKey(data, Key.left)) return "previous";
	if (data === "n" || data === "N") return "note";
}

function keyHints(keys: KeybindingsManager) {
	const label = (id: Keybinding) => {
		const key = keys.getKeys(id)[0];
		if (!key) return "(unbound)";
		const names: Record<string, string> = { enter: "Enter", escape: "Esc", up: "↑", down: "↓", pageUp: "PgUp", pageDown: "PgDn" };
		return names[key] ?? key;
	};
	return {
		confirm: label("tui.select.confirm"), save: label("tui.input.submit"), cancel: label("tui.select.cancel"),
		move: `${label("tui.select.up")}/${label("tui.select.down")} move`, page: `${label("tui.select.pageUp")}/${label("tui.select.pageDown")}`,
	};
}

export function createAskUserQuestionDialog(
	questions: readonly NormalizedQuestion[], tui: TUI, theme: Theme, keys: KeybindingsManager,
	done: (outcome: DialogOutcome) => void, signal?: AbortSignal,
) {
	const hints = keyHints(keys);
	let state: DialogState | undefined = startDialog(questions);
	let editor: Editor | undefined;
	let focused = false;
	let scroll: number | undefined;
	let cache: (Frame & { width: number; height: number }) | undefined;

	function dispose() {
		if (!state) return;
		signal?.removeEventListener("abort", abort);
		state = undefined;
		editor = undefined;
		cache = undefined;
	}
	function finish(outcome: DialogOutcome) {
		if (!state) return;
		dispose();
		done(outcome);
	}
	function abort() {
		finish({ outcome: "cancelled", reason: "aborted" });
	}
	function refresh() {
		cache = undefined;
		tui.requestRender();
	}

	// One buffer per edit. Undo, paste markers and kill-ring text must not cross fields.
	function openEditor(text: string) {
		const input = new Editor(tui, {
			borderColor: s => theme.fg("accent", s),
			selectList: {
				selectedPrefix: s => theme.fg("accent", s), selectedText: s => theme.fg("accent", s),
				description: s => theme.fg("muted", s), scrollInfo: s => theme.fg("dim", s), noMatch: s => theme.fg("warning", s),
			},
		});
		input.focused = focused;
		input.setText(text);
		input.onSubmit = value => {
			if (editor !== input) return;
			dispatch({ save: value });
			// Pi clears its buffer before onSubmit. A rejected save must remain editable.
			if (editor === input) input.setText(value);
		};
		return input;
	}

	function dispatch(action: Action) {
		if (!state) return;
		const next = transition(state, action);
		if ("outcome" in next) return finish(next);
		if (state === next) return;
		state = next;
		scroll = undefined;
		if (state.screen.kind !== "edit") editor = undefined;
		else editor ??= openEditor(editorText(state));
		refresh();
	}

	function handleInput(data: string) {
		if (!state) return;
		if (editor) {
			// A printable select-cancel binding (e.g. q) is ordinary text in an editor.
			if (matchesKey(data, Key.escape)) return dispatch("escape");
			if (isKeyRepeat(data) && keys.matches(data, "tui.input.submit")) return;
			editor.handleInput(data.replace(/[\x80-\x9f\p{Bidi_Control}]/gu, " "));
			if (editor) refresh();
			return;
		}
		if (keys.matches(data, "tui.select.cancel")) {
			if (!isKeyRepeat(data)) dispatch("escape");
			return;
		}
		if (cache?.maxTop && (keys.matches(data, "tui.select.pageUp") || keys.matches(data, "tui.select.pageDown"))) {
			const direction = keys.matches(data, "tui.select.pageUp") ? -1 : 1;
			scroll = cache.top + direction * Math.max(1, cache.pageSize - 1);
			refresh();
			return;
		}
		const action = keyAction(data, keys);
		if (action === "enter" || action === "space") {
			if (isKeyRepeat(data)) return;
			if (scroll !== undefined && !cache?.focusVisible) {
				scroll = undefined;
				return refresh();
			}
		}
		if (action) dispatch(action);
	}

	if (signal?.aborted) abort();
	else signal?.addEventListener("abort", abort, { once: true });
	return {
		get focused() { return focused; },
		set focused(value: boolean) {
			focused = value;
			if (editor) editor.focused = value;
			cache = undefined;
		},
		get capturesViewportInput() { return Boolean(cache?.maxTop); },
		render(width: number) {
			if (!state || width <= 0) return [];
			const height = Math.max(1, tui.terminal.rows - 6);
			if (cache?.width === width && cache.height === height) return cache.lines;
			// Pi 1.12 reserves one cursor cell. A one-cell layout recurses on wide glyphs.
			const editorLines = editor?.render(Math.max(3, width)) ?? [];
			const frame = renderDialog(state, theme, hints, width, height, editorLines, scroll);
			cache = { width, height, ...frame };
			return frame.lines;
		},
		invalidate() {
			cache = undefined;
			editor?.invalidate();
		},
		handleInput, dispose,
	};
}
