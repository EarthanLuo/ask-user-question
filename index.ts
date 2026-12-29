import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";
import { createAskUserQuestionDialog } from "./src/dialog.ts";
import { canAskUser, isChildProcess } from "./src/guard.ts";
import { limits, normalizeParams } from "./src/model.ts";
import { dialogResult, failure } from "./src/result.ts";
import { renderCall, renderResult } from "./src/tool-view.ts";
import type { DialogOutcome } from "./src/types.ts";

const option = Type.Object({
	label: Type.String({ minLength: 1, maxLength: limits.label, description: "Short, distinct option label" }),
	description: Type.Optional(Type.String({ maxLength: limits.description, description: "What choosing this option means" })),
});
const question = Type.Object({
	question: Type.String({ minLength: 1, maxLength: limits.question, description: "The complete question to ask" }),
	header: Type.Optional(Type.String({ maxLength: limits.header, description: "Short tab label, e.g. 'Auth method'" })),
	multiSelect: Type.Optional(Type.Boolean({ description: "Allow multiple choices (default: false)" })),
	options: Type.Array(option, { minItems: 1, maxItems: limits.options }),
	allowOther: Type.Optional(Type.Boolean({ description: "Offer a custom answer (default: true)" })),
}, { additionalProperties: false });
const parameters = Type.Object({
	questions: Type.Array(question, { minItems: 1, maxItems: limits.questions }),
}, { additionalProperties: false });
export type AskUserQuestionInput = Static<typeof parameters>;

export default function askUserQuestion(pi: ExtensionAPI): void {
	if (isChildProcess()) return;
	pi.registerTool({
		name: "AskUserQuestion",
		label: "Ask User Question",
		description: [
			"Ask the user structured single- or multi-select questions in the main interactive TUI.",
			"Other allows a custom answer unless disabled. Multiple questions include review and an optional note.",
			"Only submitted answers are returned. Cancellation or a request to chat is not a decision.",
		].join(" "),
		promptSnippet: "Ask the user structured multiple-choice questions (single/multi-select)",
		promptGuidelines: [
			`Use AskUserQuestion for meaningful choices or clarification. Ask 1-${limits.questions} concise questions with clear options; never request credentials.`,
		],
		exposure: "model-only",
		executionMode: "sequential",
		parameters,
		async execute(_id, params, signal, _onUpdate, ctx) {
			if (!canAskUser(ctx)) {
				return failure("AskUserQuestion requires the main interactive TUI. Ask in plain text instead.");
			}
			const parsed = normalizeParams(params);
			if (!parsed.questions) return failure(parsed.error);
			const { questions } = parsed;
			const sessionSignal = ctx.signal;
			const abort = signal && sessionSignal ? AbortSignal.any([signal, sessionSignal]) : signal ?? sessionSignal;
			const interrupted = () => dialogResult(questions, { outcome: "cancelled", reason: "aborted" });
			if (abort?.aborted) return interrupted();
			let dispose: (() => void) | undefined;
			try {
				const value = await ctx.ui.custom<DialogOutcome>((tui, theme, keys, done) => {
					const dialog = createAskUserQuestionDialog(questions, tui, theme, keys, done, abort);
					dispose = dialog.dispose;
					return dialog;
				}, { blocked: { kind: "question", message: "Waiting for your decision" } });
				if (abort?.aborted) return interrupted();
				if (value) return dialogResult(questions, value);
			} catch {
				if (abort?.aborted) return interrupted();
				// Host errors can contain editor buffers or local diagnostics.
			} finally {
				// The host may reject after creating the component but before mounting it.
				dispose?.();
			}
			return failure("AskUserQuestion dialog failed. Ask in plain text instead.");
		},
		renderCall(args, theme) { return renderCall(args, theme); },
		renderResult(result, options, theme, context) {
			return renderResult(result.details, theme, options.expanded, options.isPartial, context.isError);
		},
	});
}
