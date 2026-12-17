import assert from "node:assert/strict";
import { test } from "node:test";
import { canAskUser, isChildProcess } from "../src/guard.ts";
import {
	allAnswered,
	buildAnswers,
	createSelectionStates,
	firstUnanswered,
	formatAnswers,
	hasAnswer,
	initialOptionIndex,
	normalizeQuestions,
	selectedValues,
} from "../src/model.ts";

test("normalizes questions, defaults and sanitized text", () => {
	const result = normalizeQuestions([
		{ question: "  Pick\n one  ", header: "  Choice  ", options: [{ label: " A ", description: " first\tline " }, { label: "B" }] },
		{ question: "Multi", multiSelect: true, allowOther: false, options: [{ label: "X" }] },
	]);
	assert.equal(result.error, undefined);
	const questions = result.questions!;
	assert.equal(questions[0]!.question, "Pick one");
	assert.equal(questions[0]!.header, "Choice");
	assert.equal(questions[0]!.multiSelect, false);
	assert.equal(questions[0]!.allowOther, true);
	assert.deepEqual(questions[0]!.options, [{ label: "A", description: "first line" }, { label: "B" }]);
	assert.equal(questions[1]!.header, "Q2");
	assert.equal(questions[1]!.multiSelect, true);
	assert.equal(questions[1]!.allowOther, false);
});

test("validation rejects malformed questions with clear errors", () => {
	assert.match(normalizeQuestions([]).error!, /between 1 and 4/);
	assert.match(normalizeQuestions(new Array(5).fill({ question: "q", options: [{ label: "a" }] })).error!, /between 1 and 4/);
	assert.match(normalizeQuestions([{ question: " ", options: [{ label: "a" }] }]).error!, /missing question text/);
	assert.match(normalizeQuestions([{ question: "q", options: [] }]).error!, /between 1 and 8/);
	assert.match(normalizeQuestions([{ question: "q", options: new Array(9).fill({ label: "a" }).map((v, i) => ({ label: `a${i}` })) }]).error!, /between 1 and 8/);
	assert.match(normalizeQuestions([{ question: "q", options: [{ label: "a" }, { label: " A " }] }]).error!, /duplicate option label/);
	assert.match(normalizeQuestions([{ question: "x".repeat(501), options: [{ label: "a" }] }]).error!, /exceeds 500/);
	assert.match(normalizeQuestions([{ question: "q", options: [{ label: "x".repeat(101) }] }]).error!, /over 100/);
});

test("selection helpers enforce answer state and initial cursor", () => {
	const questions = normalizeQuestions([
		{ question: "single", options: [{ label: "A" }, { label: "B" }] },
		{ question: "multi", multiSelect: true, options: [{ label: "X" }, { label: "Y" }] },
	]).questions!;
	const states = createSelectionStates(questions);
	assert.equal(allAnswered(states), false);
	assert.equal(firstUnanswered(states), 0);
	states[0]!.selected.add(1);
	states[0]!.customText = " custom ";
	assert.equal(hasAnswer(states[0]!), true);
	assert.equal(initialOptionIndex(questions[0]!, states[0]!), 1);
	assert.deepEqual(selectedValues(questions[0]!, states[0]!), ["B", "custom"]);
	states[1]!.selected.add(0);
	states[1]!.selected.add(1);
	assert.equal(allAnswered(states), true);
	const answers = buildAnswers(questions, states);
	assert.deepEqual(answers[0], {
		header: "Q1",
		question: "single",
		values: ["B", "custom"],
		optionIndices: [2],
		wasCustom: true,
	});
	assert.equal(answers[1]!.values.length, 2);
	assert.match(formatAnswers(answers, "note"), /Note: note/);
	const emptyState = createSelectionStates(questions)[0]!;
	assert.equal(initialOptionIndex(questions[0]!, emptyState), 0);
	emptyState.customText = "only custom";
	assert.equal(initialOptionIndex(questions[0]!, emptyState), questions[0]!.options.length);
});

test("guard admits only visible main TUI sessions and blocks child processes", () => {
	assert.equal(canAskUser({ mode: "tui", hasUI: true }), true);
	assert.equal(canAskUser({ mode: "tui", hasUI: false }), false);
	assert.equal(canAskUser({ mode: "rpc", hasUI: true }), false);
	assert.equal(canAskUser({ mode: "print", hasUI: false }), false);
	assert.equal(isChildProcess({ PI_SUBAGENT_CHILD: "1" }), true);
	assert.equal(isChildProcess({}), false);
});
