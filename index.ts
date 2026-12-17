import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { createAskUserQuestionDialog } from "./src/dialog.ts";
import { canAskUser, isChildProcess } from "./src/guard.ts";
import { formatAnswers, normalizeQuestions } from "./src/model.ts";
import type { AnswerEntry, AskUserQuestionDetails, DialogOutcome } from "./src/types.ts";

const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 8;

const OptionSchema = Type.Object({
	label: Type.String({ description: "Short option label shown to the user" }),
	description: Type.Optional(Type.String({ description: "Explanation of what this option means" })),
});

const QuestionSchema = Type.Object({
	question: Type.String({ description: "The complete question to ask the user" }),
	header: Type.Optional(Type.String({ description: "Very short label (2-12 chars) for the tab bar, e.g. 'Auth method'" })),
	multiSelect: Type.Optional(Type.Boolean({ description: "Allow selecting multiple options (default: false)" })),
	options: Type.Array(OptionSchema, {
		description: `Available choices (1-${MAX_OPTIONS}). The user can also type a custom answer.`,
	}),
	allowOther: Type.Optional(Type.Boolean({ description: "Offer an 'Other' option for a custom answer (default: true)" })),
}, { additionalProperties: false });

const AskUserQuestionParams = Type.Object({
	questions: Type.Array(QuestionSchema, {
		minItems: 1,
		maxItems: MAX_QUESTIONS,
		description: `Questions to ask the user (1-${MAX_QUESTIONS})`,
	}),
}, { additionalProperties: false });

function errorResult(message: string, questions: AskUserQuestionDetails["questions"] = []) {
	return {
		content: [{ type: "text" as const, text: message }],
		details: { questions, answers: [], cancelled: false, error: message } satisfies AskUserQuestionDetails,
		isError: true,
	};
}

function clipLine(text: string, max: number): string {
	const normalized = text.replace(/\s+/g, " ").trim();
	return normalized.length <= max ? normalized : `${normalized.slice(0, max - 1)}…`;
}

export default function askUserQuestion(pi: ExtensionAPI): void {
	if (isChildProcess()) return;

	pi.registerTool({
		name: "AskUserQuestion",
		label: "Ask User Question",
		description: [
			"Ask the user one or more structured multiple-choice questions and wait for their answers.",
			"Use when you need the user to make a decision or clarify requirements before proceeding.",
			"Each question has options (with descriptions); set multiSelect: true to allow multiple choices.",
			"The user can always type a custom answer via the 'Other' option, add a note, or choose to chat about it.",
			"Returns the selected answers grouped by question.",
		].join(" "),
		promptSnippet: "Ask the user structured multiple-choice questions (single/multi-select)",
		promptGuidelines: [
			"Use AskUserQuestion when you need the user to choose between meaningful options or clarify requirements before proceeding; keep it to 1-4 concise questions with clear option labels and descriptions.",
		],
		executionMode: "sequential",
		parameters: AskUserQuestionParams,

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			if (!canAskUser(ctx)) {
				return errorResult(
					"AskUserQuestion requires the main interactive TUI session (not available in print/json/RPC or child sessions). Proceed with your best judgment or ask the user in plain text instead.",
				);
			}
			const normalized = normalizeQuestions(params.questions ?? []);
			if (normalized.error || !normalized.questions) {
				return errorResult(normalized.error ?? "Invalid questions.");
			}
			const questions = normalized.questions;

			const result = await ctx.ui.custom<DialogOutcome>((tui, theme, _kb, done) =>
				createAskUserQuestionDialog(questions, tui, theme, done),
			);
			if (!result) {
				return errorResult("AskUserQuestion dialog could not be displayed in this mode.", questions);
			}

			const details: AskUserQuestionDetails = {
				questions,
				answers: result.answers,
				cancelled: result.cancelled,
				...(result.chat ? { chat: true } : {}),
				...(result.note ? { note: result.note } : {}),
			};

			if (result.cancelled) {
				return {
					content: [
						{
							type: "text",
							text: result.chat
								? "User chose to chat about this instead of answering the questions."
								: "User cancelled the questions without submitting answers.",
						},
					],
					details,
				};
			}

			const summary = formatAnswers(result.answers, result.note);
			return {
				content: [{ type: "text", text: `User has answered your questions:\n${summary}` }],
				details,
			};
		},

		renderCall(args, theme) {
			const questions = Array.isArray(args.questions) ? args.questions : [];
			const count = questions.length;
			let text = theme.fg("toolTitle", theme.bold("◆ AskUserQuestion "));
			text += theme.fg("muted", `${count} question${count === 1 ? "" : "s"}`);
			if (count === 1) {
				const question = questions[0];
				const header = question.header?.trim() || "Q1";
				text += ` ${theme.fg("dim", `(${header})`)}`;
				if (question.question) text += `\n${theme.fg("muted", `  ${clipLine(question.question, 120)}`)}`;
			} else if (count > 1) {
				const headers = questions.map((question: { header?: string }, index: number) => question.header?.trim() || `Q${index + 1}`);
				text += ` ${theme.fg("dim", `(${headers.join(", ")})`)}`;
			}
			return new Text(text, 0, 0);
		},

		renderResult(result, { expanded }, theme) {
			const details = result.details as AskUserQuestionDetails | undefined;
			if (!details) {
				const first = result.content[0];
				return new Text(first?.type === "text" ? first.text : "", 0, 0);
			}
			if (details.error) return new Text(theme.fg("error", `Error: ${details.error}`), 0, 0);
			if (details.cancelled) {
				const text = details.chat ? "↗ Chat about this" : "⚠ Cancelled";
				return new Text(theme.fg("warning", text), 0, 0);
			}
			const lines = details.answers.map((answer: AnswerEntry) => {
				const header = theme.fg("accent", answer.header);
				const value = theme.fg("text", answer.values.join(", "));
				if (expanded) return `${theme.fg("success", "✓ ")}${header}: ${theme.fg("muted", answer.question)}\n    ${value}`;
				return `${theme.fg("success", "✓ ")}${header}: ${value}`;
			});
			if (details.note) lines.push(`${theme.fg("dim", "✎ Note:")} ${theme.fg("muted", details.note)}`);
			return new Text(lines.join("\n") || theme.fg("dim", "(no answers)"), 0, 0);
		},
	});
}
