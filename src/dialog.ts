import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	Editor,
	type EditorTheme,
	Key,
	matchesKey,
	truncateToWidth,
	visibleWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import {
	allAnswered,
	buildAnswers,
	createSelectionStates,
	firstUnanswered,
	hasAnswer,
	initialOptionIndex,
	selectedValues,
} from "./model.ts";
import type { DialogOutcome, NormalizedQuestion, SelectionState } from "./types.ts";

type TuiLike = ConstructorParameters<typeof Editor>[0];

/** Style a trailing "(Recommended)" suffix in muted color. */
function styleOptionLabel(label: string, color: "accent" | "text", theme: Theme): string {
	const match = /^(.*?)(\s*\(Recommended\))$/i.exec(label);
	if (!match) return theme.fg(color, label);
	return theme.fg(color, match[1]!) + theme.fg("muted", match[2]!);
}

function rule(theme: Theme, width: number): string {
	return theme.fg("borderMuted", "─".repeat(Math.max(1, width)));
}

export function createAskUserQuestionDialog(
	questions: readonly NormalizedQuestion[],
	tui: TuiLike,
	theme: Theme,
	done: (outcome: DialogOutcome) => void,
): { render(width: number): string[]; invalidate(): void; handleInput(data: string): void } {
	const isMulti = questions.length > 1;
	const submitTabIndex = questions.length;
	const totalTabs = isMulti ? questions.length + 1 : 1;
	const states: SelectionState[] = createSelectionStates(questions);

	let currentTab = 0;
	let optionIndex = 0;
	let inputMode = false;
	let editingQuestion = -1;
	let editingNote = false;
	let noteText: string | null = null;
	let warning: string | null = null;
	let cachedWidth: number | undefined;
	let cachedLines: string[] | undefined;

	const editorTheme: EditorTheme = {
		borderColor: (s) => theme.fg("accent", s),
		selectList: {
			selectedPrefix: (t) => theme.fg("accent", t),
			selectedText: (t) => theme.fg("accent", t),
			description: (t) => theme.fg("muted", t),
			scrollInfo: (t) => theme.fg("dim", t),
			noMatch: (t) => theme.fg("warning", t),
		},
	};
	const editor = new Editor(tui, editorTheme);

	function refresh(): void {
		cachedWidth = undefined;
		cachedLines = undefined;
		tui.requestRender();
	}

	function submit(cancelled: boolean, chat = false): void {
		done({
			answers: buildAnswers(questions, states, true),
			cancelled,
			chat: chat || undefined,
			note: noteText?.trim() || undefined,
		});
	}

	function openEditor(index: number): void {
		inputMode = true;
		editingQuestion = index;
		editingNote = false;
		editor.setText(states[index]?.customText ?? "");
		warning = null;
		refresh();
	}

	function openNoteEditor(): void {
		inputMode = true;
		editingQuestion = -1;
		editingNote = true;
		editor.setText(noteText ?? "");
		warning = null;
		refresh();
	}

	function closeEditor(): void {
		inputMode = false;
		editingQuestion = -1;
		editingNote = false;
		editor.setText("");
		warning = null;
		refresh();
	}

	function advanceAfterCommit(index: number): void {
		if (!isMulti) {
			submit(false);
			return;
		}
		if (index < questions.length - 1) {
			currentTab = index + 1;
			optionIndex = initialOptionIndex(questions[currentTab]!, states[currentTab]!);
		} else {
			currentTab = submitTabIndex;
			optionIndex = 0;
		}
		warning = null;
		refresh();
	}

	editor.onSubmit = (value: string) => {
		const trimmed = value.trim();
		if (editingNote) {
			noteText = trimmed.length ? trimmed : null;
			inputMode = false;
			editingNote = false;
			editor.setText("");
			warning = null;
			refresh();
			return;
		}
		const qIdx = editingQuestion;
		if (qIdx < 0) return;
		const question = questions[qIdx]!;
		const state = states[qIdx]!;
		state.customText = trimmed.length ? trimmed : null;
		inputMode = false;
		editingQuestion = -1;
		editor.setText("");
		if (question.multiSelect) {
			warning = null;
			refresh();
			return;
		}
		if (trimmed.length) {
			state.selected.clear();
			advanceAfterCommit(qIdx);
		} else {
			warning = "Answer cannot be empty. Type something or press Esc to go back.";
			refresh();
		}
	};

	function handleInput(data: string): void {
		if (inputMode) {
			if (matchesKey(data, Key.escape)) {
				closeEditor();
				return;
			}
			editor.handleInput(data);
			refresh();
			return;
		}

		if (isMulti) {
			if (matchesKey(data, Key.tab) || matchesKey(data, Key.right)) {
				currentTab = (currentTab + 1) % totalTabs;
				optionIndex = currentTab === submitTabIndex ? 0 : initialOptionIndex(questions[currentTab]!, states[currentTab]!);
				warning = null;
				refresh();
				return;
			}
			if (matchesKey(data, Key.shift("tab")) || matchesKey(data, Key.left)) {
				currentTab = (currentTab - 1 + totalTabs) % totalTabs;
				optionIndex = currentTab === submitTabIndex ? 0 : initialOptionIndex(questions[currentTab]!, states[currentTab]!);
				warning = null;
				refresh();
				return;
			}
		}

		if (isMulti && currentTab === submitTabIndex) {
			if (matchesKey(data, Key.up) || data === "k") {
				optionIndex = Math.max(0, optionIndex - 1);
				warning = null;
				refresh();
				return;
			}
			if (matchesKey(data, Key.down) || data === "j") {
				optionIndex = Math.min(1, optionIndex + 1);
				warning = null;
				refresh();
				return;
			}
			if (matchesKey(data, Key.escape)) {
				submit(true);
				return;
			}
			if (data === "n" || data === "N") {
				openNoteEditor();
				return;
			}
			if (matchesKey(data, Key.enter)) {
				if (optionIndex === 1) {
					submit(true);
					return;
				}
				if (allAnswered(states)) {
					submit(false);
					return;
				}
				const missingIndex = firstUnanswered(states);
				const missing = questions.filter((_, index) => !hasAnswer(states[index]!)).map((question) => question.header).join(", ");
				warning = `Answer remaining questions before submitting: ${missing}`;
				if (missingIndex >= 0) {
					currentTab = missingIndex;
					optionIndex = initialOptionIndex(questions[missingIndex]!, states[missingIndex]!);
				}
				refresh();
				return;
			}
			return;
		}

		const question = questions[currentTab];
		const state = states[currentTab];
		if (!question || !state) return;
		const otherRow = question.allowOther ? question.options.length : -1;
		const chatRow = question.options.length + (question.allowOther ? 1 : 0);
		const rowCount = chatRow + 1;
		const isOtherRow = optionIndex === otherRow;
		const isChatRow = optionIndex === chatRow;

		if (matchesKey(data, Key.up) || data === "k") {
			optionIndex = Math.max(0, optionIndex - 1);
			warning = null;
			refresh();
			return;
		}
		if (matchesKey(data, Key.down) || data === "j") {
			optionIndex = Math.min(rowCount - 1, optionIndex + 1);
			warning = null;
			refresh();
			return;
		}
		if (matchesKey(data, Key.escape)) {
			submit(true);
			return;
		}

		const isSpace = matchesKey(data, Key.space) || data === " ";
		const isEnter = matchesKey(data, Key.enter);
		if (isChatRow) {
			if (isEnter || isSpace) submit(true, true);
			return;
		}

		if (question.multiSelect) {
			if (isOtherRow && (isSpace || isEnter)) {
				openEditor(currentTab);
				return;
			}
			if (isSpace) {
				if (state.selected.has(optionIndex)) state.selected.delete(optionIndex);
				else state.selected.add(optionIndex);
				warning = null;
				refresh();
				return;
			}
			if (isEnter) {
				if (!hasAnswer(state)) {
					warning = "Select at least one option (Space to toggle) or press Esc to cancel.";
					refresh();
					return;
				}
				advanceAfterCommit(currentTab);
				return;
			}
			return;
		}

		if (isEnter || isSpace) {
			if (isOtherRow) {
				openEditor(currentTab);
				return;
			}
			if (optionIndex >= question.options.length) return;
			state.selected.clear();
			state.selected.add(optionIndex);
			state.customText = null;
			advanceAfterCommit(currentTab);
		}
	}

	function render(width: number): string[] {
		const renderWidth = Math.max(1, width);
		if (cachedLines && cachedWidth === renderWidth) return cachedLines;
		const lines: string[] = [];

		const addWrapped = (text: string): void => {
			lines.push(...wrapTextWithAnsi(text, renderWidth));
		};
		const addWrappedWithPrefix = (prefix: string, text: string): void => {
			const prefixWidth = visibleWidth(prefix);
			if (prefixWidth >= renderWidth) {
				addWrapped(prefix + text);
				return;
			}
			const wrapped = wrapTextWithAnsi(text, Math.max(1, renderWidth - prefixWidth));
			const continuation = " ".repeat(prefixWidth);
			for (let index = 0; index < wrapped.length; index++) {
				lines.push(`${index === 0 ? prefix : continuation}${wrapped[index]}`);
			}
		};

		const answeredCount = states.filter(hasAnswer).length;
		const title = "◆ Ask User Question";
		const progressRaw = `${answeredCount}/${questions.length} answered`;
		const gap = Math.max(1, renderWidth - visibleWidth(title) - visibleWidth(progressRaw));
		lines.push(truncateToWidth(`${theme.fg("accent", theme.bold(title))}${" ".repeat(gap)}${theme.fg("muted", progressRaw)}`, renderWidth, "…"));
		lines.push(rule(theme, renderWidth));

		if (isMulti) {
			lines.push("");
			const tabs: string[] = [];
			for (let index = 0; index < questions.length; index++) {
				const active = index === currentTab;
				const answered = hasAnswer(states[index]!);
				const header = truncateToWidth(questions[index]!.header, 16);
				const text = ` ${answered ? "●" : "○"} ${header} `;
				tabs.push(active ? theme.bg("selectedBg", theme.fg("text", text)) : theme.fg(answered ? "success" : "dim", text));
			}
			const submitActive = currentTab === submitTabIndex;
			const submitText = " ✓ Submit ";
			tabs.push(submitActive ? theme.bg("selectedBg", theme.fg("text", submitText)) : theme.fg(allAnswered(states) ? "success" : "dim", submitText));
			addWrapped(`${theme.fg("dim", "‹")}  ${tabs.join("  ")}  ${theme.fg("dim", "›")}`);
			lines.push("");
		}

		if (inputMode) {
			lines.push("");
			if (editingNote) {
				addWrapped(theme.fg("accent", theme.bold("✎ Add a note")));
			} else if (editingQuestion >= 0) {
				const question = questions[editingQuestion]!;
				addWrapped(`${theme.fg("accent", "◆ ")}${theme.fg("text", theme.bold(question.question))}`);
				addWrapped(theme.fg("muted", `${question.header} · Type a custom answer.`));
			}
			lines.push("");
			for (const line of editor.render(Math.max(1, renderWidth - 2))) lines.push(`  ${line}`);
			lines.push("");
			addWrapped(theme.fg("dim", editingNote ? "Enter save · Esc cancel" : "Enter submit · Esc back"));
		} else if (isMulti && currentTab === submitTabIndex) {
			lines.push("");
			addWrapped(theme.fg("accent", theme.bold("Review your answers")));
			lines.push("");
			let anyShown = false;
			for (let index = 0; index < questions.length; index++) {
				const question = questions[index]!;
				const state = states[index]!;
				if (!hasAnswer(state)) continue;
				anyShown = true;
				addWrapped(`${theme.fg("dim", "●")} ${theme.fg("muted", question.header)}`);
				addWrappedWithPrefix(`  ${theme.fg("accent", "→")} `, theme.fg("text", selectedValues(question, state).join(", ")));
			}
			if (noteText && noteText.trim()) {
				anyShown = true;
				addWrapped(`${theme.fg("dim", "●")} ${theme.fg("muted", "Note")}`);
				addWrappedWithPrefix(`  ${theme.fg("accent", "→")} `, theme.fg("text", noteText.trim()));
			}
			if (!anyShown) addWrapped(theme.fg("dim", "(no answers yet)"));

			lines.push("");
			lines.push(rule(theme, renderWidth));
			lines.push("");
			if (warning) {
				addWrapped(theme.fg("warning", `⚠ ${warning}`));
			} else if (!allAnswered(states)) {
				const missing = questions.filter((_, index) => !hasAnswer(states[index]!)).map((question) => question.header).join(", ");
				addWrapped(theme.fg("warning", `⚠ Answer remaining questions before submitting: ${missing}`));
			}
			addWrapped(theme.fg("dim", noteText && noteText.trim() ? "n to edit a note" : "n to add a note"));
			lines.push("");
			const submitSelected = optionIndex === 0;
			const cancelSelected = optionIndex === 1;
			addWrapped(`${submitSelected ? theme.fg("accent", "› ") : "  "}${theme.fg(submitSelected ? "accent" : "text", "1. Submit answers")}`);
			addWrapped(`${cancelSelected ? theme.fg("accent", "› ") : "  "}${theme.fg(cancelSelected ? "accent" : "text", "2. Cancel")}`);
		} else {
			const question = questions[currentTab];
			const state = states[currentTab];
			if (question && state) {
				lines.push("");
				addWrapped(`${theme.fg("accent", "◆ ")}${theme.fg("text", theme.bold(question.question))}`);
				addWrapped(theme.fg("dim", question.multiSelect ? "Select one or more · Space toggles · Enter confirms" : "Choose one"));
				lines.push("");

				const otherRow = question.allowOther ? question.options.length : -1;
				const chatRow = question.options.length + (question.allowOther ? 1 : 0);
				const rowPrefix = (row: number, checked: boolean, isCursor: boolean, color: "accent" | "text"): string => {
					const cursor = isCursor ? theme.fg("accent", "› ") : "  ";
					const marker = question.multiSelect
						? checked ? theme.fg("success", "[✓] ") : theme.fg("dim", "[ ] ")
						: checked ? theme.fg("accent", "◉ ") : theme.fg("dim", "○ ");
					return `${cursor}${marker}${theme.fg(color, `${row + 1}. `)}`;
				};

				for (let index = 0; index < question.options.length; index++) {
					const option = question.options[index]!;
					const isCursor = index === optionIndex;
					const color: "accent" | "text" = isCursor ? "accent" : "text";
					const prefix = rowPrefix(index, state.selected.has(index), isCursor, color);
					addWrappedWithPrefix(prefix, styleOptionLabel(option.label, color, theme));
					if (option.description) {
						addWrappedWithPrefix(" ".repeat(visibleWidth(prefix)), theme.fg("muted", option.description));
					}
				}

				if (question.allowOther) {
					const isCursor = optionIndex === otherRow;
					const hasCustom = Boolean(state.customText && state.customText.trim());
					const color: "accent" | "text" = isCursor || hasCustom ? "accent" : "text";
					const prefix = rowPrefix(otherRow, hasCustom, isCursor, color);
					const label = theme.fg(color, "✎ Type something.") + (hasCustom ? ` ${theme.fg("muted", state.customText!.trim())}` : "");
					addWrappedWithPrefix(prefix, label);
				}

				lines.push("");
				lines.push(rule(theme, renderWidth));
				lines.push("");
				const chatCursor = optionIndex === chatRow;
				const chatColor: "accent" | "text" = chatCursor ? "accent" : "text";
				addWrappedWithPrefix(rowPrefix(chatRow, false, chatCursor, chatColor), theme.fg(chatColor, "↗ Chat about this"));
				lines.push("");
				if (warning) {
					addWrapped(theme.fg("warning", `⚠ ${warning}`));
					lines.push("");
				}
				const tabHint = isMulti ? " · Tab switch" : "";
				const help = question.multiSelect
					? `Space toggle · Enter confirm · ↑/↓ move${tabHint} · Esc cancel`
					: `Enter select · ↑/↓ move${tabHint} · Esc cancel`;
				addWrapped(theme.fg("dim", help));
			}
		}

		lines.push(rule(theme, renderWidth));
		cachedWidth = renderWidth;
		cachedLines = lines.map((line) => truncateToWidth(line, renderWidth, "…"));
		return cachedLines;
	}

	return {
		render,
		invalidate: () => {
			cachedWidth = undefined;
			cachedLines = undefined;
		},
		handleInput,
	};
}
