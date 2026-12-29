import { formatAnswers } from "./model.ts";
import type { AskUserQuestionDetails, DialogOutcome, NormalizedQuestion } from "./types.ts";

function result(details: AskUserQuestionDetails, text: string) {
	return {
		content: [{ type: "text" as const, text }], details,
		...(details.outcome === "error" ? { isError: true } : {}),
	};
}

/** Only fixed public messages or validation errors are safe here, never an exception body. */
export function failure(error: string) {
	return result({ outcome: "error", error, questions: [], answers: [], cancelled: false }, error);
}

/** Allowlist the fields for each exit. Never spread dialog state into a Pi record. */
export function dialogResult(questions: readonly NormalizedQuestion[], value: DialogOutcome) {
	switch (value.outcome) {
		case "submitted": {
			const { answers, note } = value;
			if (!questions.length || answers.length !== questions.length || answers.some(a => !a.values.length)) {
				return failure("AskUserQuestion received an incomplete submission.");
			}
			return result({ outcome: "submitted", questions, cancelled: false, answers, ...(note ? { note } : {}) },
				`User has answered your questions:\n${formatAnswers(answers, note)}`);
		}
		case "chat":
			return result({ outcome: "chat", questions, cancelled: true, chat: true, answers: [] },
				"User chose to chat about this instead of answering the questions.");
		case "cancelled":
			if (value.reason === "aborted") {
				return result({ outcome: "cancelled", reason: "aborted", questions, cancelled: true, answers: [] },
					"AskUserQuestion was interrupted without submitting answers.");
			}
			return result({ outcome: "cancelled", questions, cancelled: true, answers: [] },
				"User cancelled the questions without submitting answers.");
		default:
			return failure("AskUserQuestion did not receive a dialog outcome.");
	}
}
