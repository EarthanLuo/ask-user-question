import type { AnswerEntry, NormalizedQuestion, QuestionInput, SelectionState } from "./types.ts";

export const MAX_QUESTIONS = 4;
export const MAX_OPTIONS = 8;
export const MAX_QUESTION_CHARS = 500;
export const MAX_OPTION_LABEL_CHARS = 100;
export const MAX_DESCRIPTION_CHARS = 500;
export const MAX_HEADER_CHARS = 20;

function sanitizeText(value: string): string {
	return value.replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim();
}

function clip(value: string, max: number, field: string): string {
	if (value.length > max) throw new Error(`${field} exceeds ${max} characters.`);
	return value;
}

export function normalizeQuestions(raw: unknown): { questions?: NormalizedQuestion[]; error?: string } {
	if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_QUESTIONS) {
		return { error: `AskUserQuestion requires between 1 and ${MAX_QUESTIONS} questions.` };
	}
	const questions: NormalizedQuestion[] = [];
	for (let index = 0; index < raw.length; index++) {
		const item = raw[index] as QuestionInput | undefined;
		if (!item || typeof item !== "object") return { error: `Question ${index + 1} is invalid.` };
		const header = sanitizeText(typeof item.header === "string" ? item.header : "").slice(0, MAX_HEADER_CHARS) || `Q${index + 1}`;
		const questionText = sanitizeText(typeof item.question === "string" ? item.question : "");
		if (!questionText) return { error: `Question ${index + 1} is missing question text.` };
		if (questionText.length > MAX_QUESTION_CHARS) return { error: `Question ${index + 1} (${header}) exceeds ${MAX_QUESTION_CHARS} characters.` };
		const rawOptions = Array.isArray(item.options) ? item.options : [];
		if (rawOptions.length < 1 || rawOptions.length > MAX_OPTIONS) {
			return { error: `Question ${index + 1} (${header}) must have between 1 and ${MAX_OPTIONS} options.` };
		}
		const seen = new Set<string>();
		const options = [];
		for (const rawOption of rawOptions) {
			const label = sanitizeText(typeof rawOption?.label === "string" ? rawOption.label : "");
			if (!label) return { error: `Question ${index + 1} (${header}) has an option with an empty label.` };
			if (label.length > MAX_OPTION_LABEL_CHARS) return { error: `Question ${index + 1} (${header}) has an option label over ${MAX_OPTION_LABEL_CHARS} characters.` };
			const key = label.toLowerCase();
			if (seen.has(key)) return { error: `Question ${index + 1} (${header}) has duplicate option label "${label}".` };
			seen.add(key);
			const description = sanitizeText(typeof rawOption?.description === "string" ? rawOption.description : "");
			if (description.length > MAX_DESCRIPTION_CHARS) return { error: `Question ${index + 1} (${header}) has an option description over ${MAX_DESCRIPTION_CHARS} characters.` };
			options.push(description ? { label, description } : { label });
		}
		questions.push({
			question: questionText,
			header,
			options,
			multiSelect: item.multiSelect === true,
			allowOther: item.allowOther !== false,
		});
	}
	return { questions };
}

export function createSelectionStates(questions: readonly NormalizedQuestion[]): SelectionState[] {
	return questions.map(() => ({ selected: new Set<number>(), customText: null }));
}

export function hasAnswer(state: SelectionState): boolean {
	return state.selected.size > 0 || (state.customText !== null && state.customText.trim().length > 0);
}

export function allAnswered(states: readonly SelectionState[]): boolean {
	return states.every(hasAnswer);
}

export function firstUnanswered(states: readonly SelectionState[]): number {
	return states.findIndex((state) => !hasAnswer(state));
}

export function selectedValues(question: NormalizedQuestion, state: SelectionState): string[] {
	const values: string[] = [];
	for (let index = 0; index < question.options.length; index++) {
		if (state.selected.has(index)) values.push(question.options[index]!.label);
	}
	const custom = state.customText?.trim();
	if (custom) values.push(custom);
	return values;
}

export function buildAnswers(questions: readonly NormalizedQuestion[], states: readonly SelectionState[], onlyAnswered = true): AnswerEntry[] {
	const answers: AnswerEntry[] = [];
	for (let qi = 0; qi < questions.length; qi++) {
		const question = questions[qi]!;
		const state = states[qi]!;
		if (onlyAnswered && !hasAnswer(state)) continue;
		const values: string[] = [];
		const optionIndices: number[] = [];
		for (let oi = 0; oi < question.options.length; oi++) {
			if (state.selected.has(oi)) {
				values.push(question.options[oi]!.label);
				optionIndices.push(oi + 1);
			}
		}
		let wasCustom = false;
		const custom = state.customText?.trim();
		if (custom) {
			values.push(custom);
			wasCustom = true;
		}
		answers.push({
			header: question.header,
			question: question.question,
			values,
			optionIndices,
			wasCustom,
		});
	}
	return answers;
}

export function initialOptionIndex(question: NormalizedQuestion, state: SelectionState): number {
	if (question.multiSelect) return 0;
	const selected = Array.from(state.selected)[0];
	if (selected !== undefined) return selected;
	if (question.allowOther && state.customText) return question.options.length;
	return 0;
}

export function formatAnswers(answers: readonly AnswerEntry[], note?: string): string {
	const lines = answers.map((answer, index) => `${index + 1}. [${answer.header}] ${answer.question} => ${answer.values.join(", ")}`);
	if (note?.trim()) lines.push(`Note: ${note.trim()}`);
	return lines.join("\n");
}
