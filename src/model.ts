import type { AnswerEntry, AskOption, NormalizedQuestion, SelectionState } from "./types.ts";

/** Shared by the provider declaration, runtime validation, editor and historical views. */
export const limits = {
	questions: 4, options: 8, question: 500, header: 20, label: 100, description: 500, freeText: 2000,
} as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** JSON Schema maxLength counts Unicode code points, not UTF-16 code units. */
export function exceeds(text: string, max: number): boolean {
	return text.length > max && (text.length > 2 * max || Array.from(text).length > max);
}

function visibleText(text: string): string {
	// Keep joiners in real text (including emoji), but reject invisible-only input.
	return text.replace(/\p{Default_Ignorable_Code_Point}/gu, "").trim() ? text : "";
}

export function cleanText(text: string): string {
	return visibleText(text.replace(/[\u00ad\u200b\u2060\ufeff]/gu, "").replace(/[\p{Cc}\p{Bidi_Control}\s]+/gu, " ").trim());
}

/** Preserve intentional line breaks and spacing in the operator's text. */
export function cleanDraft(text: string): string {
	return visibleText(text.replace(/\r\n?/g, "\n").replace(/[\p{Cc}\p{Bidi_Control}]/gu, c => c === "\n" ? c : " ").trim());
}

type Validation = { questions: NormalizedQuestion[]; error?: never } | { error: string; questions?: never };

export function normalizeParams(params: unknown): Validation {
	if (!isRecord(params) || Object.keys(params).some(key => key !== "questions")) {
		return { error: "Expected an object with a questions array." };
	}
	return normalizeQuestions(params.questions);
}

export function normalizeQuestions(raw: unknown): Validation {
	if (!Array.isArray(raw) || raw.length < 1 || raw.length > limits.questions) {
		return { error: `AskUserQuestion requires between 1 and ${limits.questions} questions.` };
	}
	const questions: NormalizedQuestion[] = [];
	for (const [index, item] of raw.entries()) {
		const name = `Question ${index + 1}`;
		if (!isRecord(item) || Object.keys(item).some(key => !["question", "header", "options", "multiSelect", "allowOther"].includes(key))) {
			return { error: `${name} has an invalid shape.` };
		}
		if (typeof item.question !== "string") return { error: `${name} is missing question text.` };
		if (exceeds(item.question, limits.question)) return { error: `${name} exceeds ${limits.question} characters.` };
		const question = cleanText(item.question);
		if (!question) return { error: `${name} is missing question text.` };
		if (item.header !== undefined && typeof item.header !== "string") return { error: `${name} header must be text.` };
		if (exceeds(item.header ?? "", limits.header)) return { error: `${name} header exceeds ${limits.header} characters.` };
		const header = cleanText(item.header ?? "") || `Q${index + 1}`;
		for (const flag of ["multiSelect", "allowOther"]) {
			if (item[flag] !== undefined && typeof item[flag] !== "boolean") return { error: `${name} ${flag} must be a boolean.` };
		}
		if (!Array.isArray(item.options) || item.options.length < 1 || item.options.length > limits.options) {
			return { error: `${name} must have between 1 and ${limits.options} options.` };
		}
		const seen = new Set<string>();
		const options: AskOption[] = [];
		for (const option of item.options) {
			if (!isRecord(option) || typeof option.label !== "string") return { error: `${name} needs an option label.` };
			if (exceeds(option.label, limits.label)) return { error: `${name} has an option label over ${limits.label} characters.` };
			const label = cleanText(option.label);
			if (!label) return { error: `${name} has an option with an empty label.` };
			const key = label.replace(/\p{Default_Ignorable_Code_Point}/gu, "").normalize("NFC").toLowerCase();
			if (seen.has(key)) return { error: `${name} has a duplicate option label.` };
			seen.add(key);
			if (option.description !== undefined && typeof option.description !== "string") {
				return { error: `${name} option descriptions must be text.` };
			}
			if (exceeds(option.description ?? "", limits.description)) {
				return { error: `${name} has an option description over ${limits.description} characters.` };
			}
			const description = cleanText(option.description ?? "");
			options.push(description ? { label, description } : { label });
		}
		questions.push({ question, header, options, multiSelect: item.multiSelect === true, allowOther: item.allowOther !== false });
	}
	return { questions };
}

export function createSelectionStates(questions: readonly NormalizedQuestion[]): SelectionState[] {
	return questions.map(() => ({ selected: new Set<number>(), customText: null }));
}

export function hasAnswer(state: SelectionState): boolean {
	return state.selected.size > 0 || Boolean(state.customText?.trim());
}

export function firstUnanswered(states: readonly SelectionState[]): number {
	return states.findIndex(state => !hasAnswer(state));
}

export function allAnswered(states: readonly SelectionState[]): boolean {
	return firstUnanswered(states) === -1;
}

function answerFor(question: NormalizedQuestion, state: SelectionState): AnswerEntry {
	const optionIndices = question.options.flatMap((_, index) => state.selected.has(index) ? [index + 1] : []);
	const values = optionIndices.map(index => question.options[index - 1]!.label);
	const custom = state.customText?.trim();
	if (custom) values.push(custom);
	return { header: question.header, question: question.question, values, optionIndices, wasCustom: Boolean(custom) };
}

export function selectedValues(question: NormalizedQuestion, state: SelectionState): string[] {
	return answerFor(question, state).values;
}

export function buildAnswers(questions: readonly NormalizedQuestion[], states: readonly SelectionState[]): AnswerEntry[] {
	if (states.length !== questions.length || !allAnswered(states)) throw new Error("Incomplete submission.");
	return questions.map((question, index) => answerFor(question, states[index]!));
}

export function initialOptionIndex(question: NormalizedQuestion, state: SelectionState): number {
	if (question.multiSelect) return 0;
	return state.selected.values().next().value ?? (question.allowOther && state.customText ? question.options.length : 0);
}

export function formatAnswers(answers: readonly AnswerEntry[], note?: string): string {
	const lines = answers.map((answer, index) => `${index + 1}. [${answer.header}] ${answer.question} => ${answer.values.join(", ")}`);
	if (note?.trim()) lines.push(`Note: ${note.trim()}`);
	return lines.join("\n");
}
