import assert from "node:assert/strict";
import { test } from "node:test";
import { limits, normalizeParams, normalizeQuestions } from "../src/model.ts";
import { type Action, type DialogState, editorText, startDialog, transition } from "../src/state.ts";
import type { DialogOutcome } from "../src/types.ts";

const single = { question: "Where?", options: [{ label: "North" }, { label: "South" }] };
const multi = { ...single, question: "Which?", multiSelect: true };
const start = (...raw: unknown[]) => startDialog(normalizeQuestions(raw).questions!);

function play(before: DialogState, ...actions: Action[]) {
	let step: DialogState | DialogOutcome = before;
	for (const action of actions) {
		assert.ok(!("outcome" in step), "dialog finished prematurely");
		step = transition(step, action);
	}
	return step;
}

function open(before: DialogState, ...actions: Action[]) {
	const state = play(before, ...actions);
	assert.ok(!("outcome" in state));
	return state;
}

function submit(before: DialogState, ...actions: Action[]) {
	const result = play(before, ...actions);
	assert.ok("outcome" in result && result.outcome === "submitted");
	return result;
}

test("validate shape, booleans, lengths and normalized duplicate labels at use", () => {
	for (const params of [undefined, null, [], { questions: [single], extra: 1 }, { questions: "wrong" }]) {
		assert.ok(normalizeParams(params).error);
	}
	for (const patch of [
		{ multiSelect: "false" }, { allowOther: 1 }, { header: null }, { typo: true }, { header: "x".repeat(21) },
		{ question: "\x1b\x9b\u202e" }, { options: [null] }, { options: [{ label: 1 }] },
		{ options: [{ label: "a", description: 1 }] }, { options: [{ label: "a", description: "x".repeat(501) }] },
		{ options: [{ label: "é" }, { label: "E\u0301" }] },
		{ question: "\u200b" }, { options: [{ label: "\u200d" }] }, { options: [{ label: "Yes" }, { label: "Yes\u200b" }] },
	]) assert.ok(normalizeQuestions([{ ...single, ...patch }]).error);
	assert.equal(normalizeQuestions([{ ...single, header: "🧭".repeat(20) }]).questions?.[0]?.header, "🧭".repeat(20));
});

test("single selection is explicit; moving, note and tab keys cannot submit", () => {
	const initial = start(single);
	const after = open(initial, "down", "next", "previous", "note");
	assert.equal(after.selections[0]!.selected.size, 0);
	assert.deepEqual(submit(after, "enter").answers[0]!.optionIndices, [2]);
	assert.deepEqual(submit(initial, "space").answers[0]!.optionIndices, [1]);
	assert.deepEqual(play(start({ ...single, allowOther: false }), "down", "down", "enter"), { outcome: "chat" });
});

test("empty multi-select cannot advance; toggles and Other are independent and ordered", () => {
	const initial = start(multi);
	const before = structuredClone(initial);
	const missing = open(initial, "enter");
	assert.match(missing.warning!, /at least one/);
	const actions: Action[] = ["down", "space", "up", "space", "down", "space", "space", "down", "enter", { save: " East " }];
	const after = open(initial, ...actions);
	assert.deepEqual(initial, before);
	assert.deepEqual(play(structuredClone(before), ...actions), after);
	assert.deepEqual(submit(after, "enter").answers[0], {
		header: "Q1", question: "Which?", values: ["North", "South", "East"], optionIndices: [1, 2], wasCustom: true,
	});
	const cleared = submit(after, "down", "down", "space", { save: " " }, "enter");
	assert.deepEqual(cleared.answers[0]!.values, ["North", "South"]);
});

test("review jumps to the first missing question, preserves later answers and allows replacement", () => {
	const review = open(start(single, single), "next", "down", "enter");
	assert.equal(review.screen.kind, "review");
	const gap = open(review, "enter");
	assert.deepEqual(gap.screen, { kind: "question", index: 0, row: 0 });
	assert.match(gap.warning!, /Q1/);
	const back = open(gap, "enter");
	assert.deepEqual(back.screen, { kind: "question", index: 1, row: 1 });
	const replaced = submit(back, "up", "enter", "previous", "down", "enter", "enter");
	assert.deepEqual(replaced.answers.map(a => a.values), [["North"], ["South"]]);
});

test("custom edits and note edits support back, replacement and removal without leaking prior drafts", () => {
	const state = open(start(single, single), "down", "down", "enter", { save: "DRAFT" }, "enter", "note", { save: "NOTE" });
	const editing = open(state, "next", "enter");
	assert.equal(editorText(editing), "DRAFT");
	const invalid = open(editing, { save: "  " });
	assert.match(invalid.warning!, /empty/);
	assert.match(open(editing, { save: "\u200b" }).warning!, /empty/);
	assert.deepEqual(submit(editing, { save: "👩‍💻" }, "next", "enter").answers[0]!.values, ["👩‍💻"]);
	assert.equal(editorText(invalid), "DRAFT");
	const review = open(invalid, "escape", "up", "enter", "next", "note");
	assert.equal(editorText(review), "NOTE");
	assert.equal(submit(review, "escape", "enter").note, "NOTE");
	const result = submit(review, { save: "  " }, "enter");
	assert.ok(!("note" in result));
	assert.doesNotMatch(JSON.stringify(result), /DRAFT|NOTE/);
	assert.deepEqual(result.answers[0]!.values, ["South"]);
});

test("no draft-carrying fields on cancel or chat, even after completing review", () => {
	const review = open(start(single, multi), "down", "down", "enter", { save: "PRIVATE" }, "space", "enter", "note", { save: "NOTE" });
	assert.deepEqual(transition(review, "escape"), { outcome: "cancelled" });
	assert.deepEqual(play(review, "down", "enter"), { outcome: "cancelled" });
	assert.deepEqual(play(review, "next", "down", "space"), { outcome: "chat" });
	assert.deepEqual(play(review, "previous", "escape"), { outcome: "cancelled" });
});

test("over-limit saves stay in the editor and never silently truncate", () => {
	const tooLong = { save: "🧭".repeat(limits.freeText + 1) };
	const editing = open(start(single), "down", "down", "enter", tooLong);
	assert.equal(editing.screen.kind, "edit");
	assert.match(editing.warning!, /2000/);
	assert.deepEqual(submit(editing, { save: " yes\x1b\nno\u202e" }).answers[0]!.values, ["yes \nno"]);
	const note = open(start(single, single), "enter", "enter", "note", tooLong);
	assert.equal(note.screen.kind, "edit");
	const exact = "🧭".repeat(limits.freeText);
	assert.equal(submit(note, { save: exact }, "enter").note, exact);
});
