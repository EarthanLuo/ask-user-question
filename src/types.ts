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

/** Local draft: zero-based indices. Never returned to Pi. */
export interface SelectionState {
	selected: Set<number>;
	customText: string | null;
}

export interface AnswerEntry {
	header: string;
	question: string;
	/** Labels in display order, followed by the custom answer if present. */
	values: string[];
	/** One-based option indices; never includes Other. */
	optionIndices: number[];
	wasCustom: boolean;
}

export type DialogOutcome =
	| { outcome: "submitted"; answers: AnswerEntry[]; note?: string }
	| { outcome: "cancelled"; reason?: "aborted" }
	| { outcome: "chat" };

/** The legacy flags are derived here, never used to drive the dialog. */
export type AskUserQuestionDetails = { questions: readonly NormalizedQuestion[] } & (
	| { outcome: "submitted"; cancelled: false; answers: AnswerEntry[]; note?: string }
	| { outcome: "cancelled"; cancelled: true; answers: []; reason?: "aborted" }
	| { outcome: "chat"; cancelled: true; answers: []; chat: true }
	| { outcome: "error"; cancelled: false; answers: []; error: string }
);
