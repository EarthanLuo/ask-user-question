import {
	buildAnswers, cleanDraft, createSelectionStates, exceeds, firstUnanswered, hasAnswer, initialOptionIndex, limits,
} from "./model.ts";
import type { DialogOutcome, NormalizedQuestion, SelectionState } from "./types.ts";

type Page = { kind: "question"; index: number; row: number } | { kind: "review"; row: number };
export interface DialogState {
	questions: readonly NormalizedQuestion[];
	selections: readonly SelectionState[];
	note?: string;
	screen: Page | { kind: "edit"; from: Page };
	warning?: string;
}

export type Action = "up" | "down" | "previous" | "next" | "enter" | "space" | "escape" | "note" | { save: string };

export function startDialog(questions: readonly NormalizedQuestion[]): DialogState {
	return { questions, selections: createSelectionStates(questions), screen: { kind: "question", index: 0, row: 0 } };
}

/** The renderer and keyboard actions must agree on exactly which rows are reachable. */
export function questionRows(question: NormalizedQuestion): (number | "other" | "chat")[] {
	return [...question.options.keys(), ...(question.allowOther ? ["other" as const] : []), "chat"];
}

export function editorText(state: DialogState): string {
	if (state.screen.kind !== "edit") return "";
	const { from } = state.screen;
	return (from.kind === "review" ? state.note : state.selections[from.index]!.customText) ?? "";
}

function goTo(state: DialogState, index: number): DialogState {
	const { questions, selections } = state;
	const screen: Page = index === questions.length
		? { kind: "review", row: 0 }
		: { kind: "question", index, row: initialOptionIndex(questions[index]!, selections[index]!) };
	return { ...state, screen, warning: undefined };
}

function replaceSelection(state: DialogState, index: number, selection: SelectionState): DialogState {
	const selections = state.selections.slice();
	selections[index] = selection;
	return { ...state, selections, warning: undefined };
}

function submit(state: DialogState): DialogState | DialogOutcome {
	const missing = firstUnanswered(state.selections);
	if (missing !== -1) {
		return { ...goTo(state, missing), warning: `Answer ${state.questions[missing]!.header} before submitting.` };
	}
	return {
		outcome: "submitted", answers: buildAnswers(state.questions, state.selections),
		...(state.note ? { note: state.note } : {}),
	};
}

function confirm(state: DialogState, index: number): DialogState | DialogOutcome {
	return state.questions.length === 1 ? submit(state) : goTo(state, index + 1);
}

function save(state: DialogState, from: Page, raw: string): DialogState | DialogOutcome {
	if (exceeds(raw, limits.freeText)) return { ...state, warning: `Shorten to ${limits.freeText} characters or fewer.` };
	const text = cleanDraft(raw);
	if (from.kind === "review") return { ...state, screen: from, note: text || undefined, warning: undefined };
	const { index } = from;
	if (state.questions[index]!.multiSelect) {
		const updated = replaceSelection(state, index, { ...state.selections[index]!, customText: text || null });
		// Enter now confirms the selection rather than immediately reopening Other.
		return goTo(updated, index);
	}
	if (!text) return { ...state, warning: "Answer cannot be empty. Type an answer or go back." };
	return confirm(replaceSelection(state, index, { selected: new Set(), customText: text }), index);
}

/** One pure step. Only an explicit confirmation can cross the submission boundary. */
export function transition(state: DialogState, action: Action): DialogState | DialogOutcome {
	const { screen, questions, selections } = state;
	if (screen.kind === "edit") {
		if (action === "escape") return { ...state, screen: screen.from, warning: undefined };
		return typeof action === "object" ? save(state, screen.from, action.save) : state;
	}
	if (action === "escape") return { outcome: "cancelled" };
	if (action === "next" || action === "previous") {
		if (questions.length === 1) return state;
		const tab = screen.kind === "review" ? questions.length : screen.index;
		const count = questions.length + 1;
		return goTo(state, (tab + (action === "next" ? 1 : -1) + count) % count);
	}
	if (action === "up" || action === "down") {
		const last = screen.kind === "review" ? 1 : questionRows(questions[screen.index]!).length - 1;
		const row = Math.max(0, Math.min(last, screen.row + (action === "down" ? 1 : -1)));
		return { ...state, screen: { ...screen, row }, warning: undefined };
	}
	if (screen.kind === "review") {
		if (action === "note") return { ...state, screen: { kind: "edit", from: screen }, warning: undefined };
		if (action !== "enter") return state;
		return screen.row === 1 ? { outcome: "cancelled" } : submit(state);
	}
	if (action !== "space" && action !== "enter") return state;
	const { index } = screen;
	const question = questions[index]!;
	const current = selections[index]!;
	const row = questionRows(question)[screen.row]!;
	if (row === "chat") return { outcome: "chat" };
	if (row === "other") return { ...state, screen: { kind: "edit", from: screen }, warning: undefined };
	if (!question.multiSelect) {
		return confirm(replaceSelection(state, index, { selected: new Set([row]), customText: null }), index);
	}
	if (action === "space") {
		const selected = new Set(current.selected);
		if (selected.has(row)) selected.delete(row);
		else selected.add(row);
		return replaceSelection(state, index, { ...current, selected });
	}
	if (!hasAnswer(current)) return { ...state, warning: "Select at least one option with Space." };
	return confirm(state, index);
}
