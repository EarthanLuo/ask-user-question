import type { Theme } from "@earendil-works/pi-coding-agent";
import { Text, truncateToWidth } from "@earendil-works/pi-tui";
import { cleanDraft, cleanText, exceeds, isRecord, limits, normalizeQuestions } from "./model.ts";

/** Arguments can be partial, invalid or from a different version of the tool. */
export function renderCall(args: unknown, theme: Theme): Text {
	const title = theme.fg("toolTitle", theme.bold("◆ AskUserQuestion"));
	const { questions } = normalizeQuestions(isRecord(args) ? args.questions : undefined);
	if (!questions) return new Text(title, 0, 0);
	const count = questions.length;
	const labels = questions.map(q => q.header).join(" · ");
	const preview = count === 1 ? `\n${theme.fg("muted", truncateToWidth(questions[0]!.question, 120))}` : "";
	return new Text(`${title} ${theme.fg("muted", `${count} question${count === 1 ? "" : "s"}`)} ${theme.fg("dim", labels)}${preview}`, 0, 0);
}

function validText(value: unknown, max: number): value is string {
	return typeof value === "string" && !exceeds(value, max) && Boolean(cleanText(value));
}

/** Inspect only the recorded result. In particular, old cancellation records may contain drafts. */
export function renderResult(raw: unknown, theme: Theme, expanded: boolean, partial: boolean, isError: boolean): Text {
	const status = (color: "error" | "warning" | "muted", text: string) => new Text(theme.fg(color, text), 0, 0);
	const unknown = () => status("muted", "Outcome unknown");
	if (partial) return status("muted", "Waiting for your decision");
	if (isError || (isRecord(raw) && (raw.outcome === "error" || raw.error !== undefined))) {
		const message = isRecord(raw) && raw.outcome === "error" && validText(raw.error, 300) ? cleanText(raw.error) : "Question failed";
		return status("error", `Error: ${message}`);
	}
	if (!isRecord(raw)) return unknown();
	if (raw.outcome === "chat" || raw.chat === true) return status("warning", "↗ Chat about this");
	if (raw.outcome === "cancelled" || raw.cancelled === true) {
		return status("warning", raw.reason === "aborted" ? "Interrupted" : "Cancelled");
	}
	if ((raw.outcome !== undefined && raw.outcome !== "submitted") || raw.cancelled !== false ||
		!Array.isArray(raw.answers) || !raw.answers.length || raw.answers.length > limits.questions ||
		!Array.isArray(raw.questions) || raw.questions.length !== raw.answers.length) return unknown();

	const lines: string[] = [];
	const display = (text: string) => expanded ? cleanDraft(text) : truncateToWidth(cleanText(text), 80);
	for (const answer of raw.answers) {
		if (!isRecord(answer) || !validText(answer.header, limits.header) || !validText(answer.question, limits.question) ||
			!Array.isArray(answer.values) || !answer.values.length || answer.values.length > limits.options + 1 ||
			!answer.values.every(value => validText(value, limits.freeText))) return unknown();
		const header = theme.fg("accent", cleanText(answer.header));
		const question = expanded ? `${theme.fg("muted", cleanText(answer.question))}\n    ` : "";
		lines.push(`${theme.fg("success", "✓")} ${header}: ${question}${display(answer.values.join(", "))}`);
	}
	if (validText(raw.note, limits.freeText)) lines.push(`${theme.fg("muted", "Note:")} ${display(raw.note)}`);
	return new Text(lines.join("\n"), 0, 0);
}
