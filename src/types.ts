export interface AskOption {
	label: string;
	description?: string;
}

export interface NormalizedQuestion {
	question: string;
	header: string;
	options: AskOption[];
	multiSelect: boolean;
	allowOther: boolean;
}

export interface AnswerEntry {
	header: string;
	question: string;
	/** Selected option labels plus any custom answer, in display order. */
	values: string[];
	/** 1-based option indices that were selected (custom answers excluded). */
	optionIndices: number[];
	wasCustom: boolean;
}

export interface AskUserQuestionDetails {
	questions: NormalizedQuestion[];
	answers: AnswerEntry[];
	cancelled: boolean;
	chat?: boolean;
	note?: string;
	error?: string;
}

export interface SelectionState {
	selected: Set<number>;
	customText: string | null;
}

export interface DialogOutcome {
	answers: AnswerEntry[];
	cancelled: boolean;
	chat?: boolean;
	note?: string;
}

export interface QuestionInput {
	question?: string;
	header?: string;
	multiSelect?: boolean;
	options?: Array<{ label?: string; description?: string }>;
	allowOther?: boolean;
}
