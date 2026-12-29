import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { hasAnswer, selectedValues } from "./model.ts";
import { type DialogState, questionRows } from "./state.ts";

export interface Frame {
	lines: string[];
	top: number;
	maxTop: number;
	pageSize: number;
	focusVisible: boolean;
}

export interface Hints {
	confirm: string;
	cancel: string;
	save: string;
	move: string;
	page: string;
}

/** No editor, callbacks or mutable selection state in the layout path. */
export function renderDialog(
	state: DialogState, theme: Theme, hints: Hints, width: number, height: number,
	editorLines: readonly string[], scroll?: number,
): Frame {
	const { questions, selections, screen } = state;
	const page = screen.kind === "edit" ? screen.from : screen;
	const current = page.kind === "review" ? questions.length : page.index;
	const count = selections.filter(hasAnswer).length;
	const multi = questions.length > 1;
	const progress = `${count}/${questions.length}`;
	const title = width >= 32 ? "◆ Ask User Question" : "◆ Ask";
	const gap = " ".repeat(Math.max(1, width - visibleWidth(title) - progress.length));
	const head = [theme.fg("accent", theme.bold(title)) + gap + theme.fg("muted", progress), theme.fg("borderMuted", "─".repeat(width))];
	if (multi) {
		const tabs = [...questions.map((q, i) => `${hasAnswer(selections[i]!) ? "●" : "○"} ${q.header}`), "Review"];
		const full = tabs.map((tab, i) => i === current ? theme.fg("accent", theme.bold(`[${tab}]`)) : theme.fg("muted", tab)).join("  ");
		const active = page.kind === "review" ? "Review" : `${current + 1}/${questions.length} · ${tabs[current]}`;
		head.push(visibleWidth(full) <= width ? full : theme.fg("accent", active));
	}

	const body: string[] = [];
	function wrap(text: string, prefix = "") {
		const indent = visibleWidth(prefix);
		if (!indent || width - indent < 4) {
			body.push(...wrapTextWithAnsi(prefix + text, width));
			return;
		}
		wrapTextWithAnsi(text, width - indent).forEach((line, i) => body.push((i ? " ".repeat(indent) : prefix) + line));
	}
	const cursor = (active: boolean) => active ? theme.fg("accent", "› ") : "  ";
	const help: string[] = [];
	let focus = 0;
	if (screen.kind === "edit") {
		const note = page.kind === "review";
		const label = note ? "Note" : `Other · ${questions[page.index]!.question}`;
		body.push(theme.fg("accent", theme.bold(truncateToWidth(label, width))), ...editorLines);
		const send = !note && !multi && !questions[page.index]!.multiSelect;
		help.push(`${hints.save} ${send ? "submit" : "save"}`, "Esc back");
	} else if (screen.kind === "review") {
		for (const [i, question] of questions.entries()) {
			const values = selectedValues(question, selections[i]!);
			const name = question.header === `Q${i + 1}` ? question.question : question.header;
			const prefix = theme.fg("muted", `${i + 1}. ${name}: `);
			const value = values.length ? theme.fg("text", values.join(", ")) : theme.fg("warning", "Unanswered");
			if (visibleWidth(prefix) > width / 2) {
				wrap(prefix);
				wrap(value, "  ");
			} else wrap(value, prefix);
		}
		if (state.note) wrap(theme.fg("text", state.note), theme.fg("muted", "Note: "));
		for (const [i, label] of ["Submit answers", "Cancel"].entries()) {
			const active = screen.row === i;
			if (active) focus = body.length;
			wrap(theme.fg(active ? "accent" : "text", label), cursor(active));
		}
		help.push(`${hints.confirm} ${screen.row === 1 ? "cancel" : count < questions.length ? "find gap" : "submit"}`, "n Note");
	} else {
		const question = questions[screen.index]!;
		const draft = selections[screen.index]!;
		wrap(theme.fg("text", theme.bold(question.question)));
		const rows = questionRows(question);
		for (const [i, row] of rows.entries()) {
			const active = screen.row === i;
			if (active) focus = body.length;
			const color = active ? "accent" : "text";
			if (row === "chat") {
				wrap(theme.fg(active ? "accent" : "muted", "↗ Chat about this"), cursor(active));
			} else {
				const checked = row === "other" ? Boolean(draft.customText) : draft.selected.has(row);
				const mark = question.multiSelect ? (checked ? "[✓]" : "[ ]") : (checked ? "●" : "○");
				const prefix = cursor(active) + theme.fg(checked ? "success" : "dim", `${mark} `);
				const option = row === "other" ? undefined : question.options[row];
				const label = option?.label ?? (draft.customText ? `Other: ${draft.customText}` : "Other…");
				wrap(theme.fg(color, label), prefix);
				if (option?.description) wrap(theme.fg("muted", option.description), " ".repeat(visibleWidth(prefix)));
			}
		}
		const row = rows[screen.row];
		if (question.multiSelect && typeof row === "number") help.push("Space toggle");
		const chat = count || state.note ? "chat (discard drafts)" : "chat";
		const action = row === "chat" ? chat : row === "other" ? "edit" : multi ? "next" : "submit";
		help.push(`${hints.confirm} ${action}`, hints.move);
	}
	if (screen.kind !== "edit") {
		if (multi) help.push("←/→ tabs");
		help.push(`${hints.cancel} cancel`);
	}

	// Keep the focused row and controls reachable even with eight long descriptions.
	const foot = state.warning ? wrapTextWithAnsi(theme.fg("warning", state.warning), width) : [];
	const controls = wrapTextWithAnsi(theme.fg("dim", help.join(" · ")), width);
	const available = Math.max(1, height - head.length - foot.length - controls.length);
	const paged = screen.kind !== "edit" && body.length > available;
	const pageSize = paged ? Math.max(1, available - 1) : body.length;
	const maxTop = body.length - pageSize;
	const auto = focus - Math.floor(pageSize / 2);
	const top = Math.max(0, Math.min(scroll ?? auto, maxTop));
	const focusVisible = top <= focus && focus < top + pageSize;
	if (paged) foot.unshift(theme.fg("muted", `↑${top} ↓${maxTop - top} · ${hints.page}`));
	if (focusVisible) foot.push(...controls);
	else foot.push(theme.fg("dim", `${hints.confirm} refocus · ${hints.cancel} cancel`));
	const lines = [...head, ...body.slice(top, top + pageSize), ...foot].map(line => truncateToWidth(line, width));
	return { lines, top, maxTop, pageSize, focusVisible };
}
