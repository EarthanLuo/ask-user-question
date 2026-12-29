import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { createRequire, registerHooks } from "node:module";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { limits } from "../src/model.ts";

const modules = process.env.PI_MODULES;
const host = modules && createRequire(resolve(modules, "../package.json"));
registerHooks({
	resolve(name, context, next) {
		if (name !== "@earendil-works/pi-tui" && name !== "typebox") return next(name, context);
		const url = host ? pathToFileURL(host.resolve(name)) : new URL("./pi-stub.ts", import.meta.url);
		return next(url.href, context);
	},
});
const { default: register } = await import("../index.ts");
const { getKeybindings, visibleWidth } = await import("@earendil-works/pi-tui");
const theme = { fg: (_color: string, s: string) => s, bold: (s: string) => s };
const enter = "\r", esc = "\x1b", tab = "\t", back = "\x1b[Z", down = "\x1b[B";
const paste = (text: string) => `\x1b[200~${text}\x1b[201~`;
const q = { question: "Pick one", options: [{ label: "A" }, { label: "B" }] };
const pair = { questions: [q, { ...q, multiSelect: true }] };
const main = { mode: "tui", hasUI: true };

function tools() {
	const items: any[] = [];
	register({ registerTool: (tool: unknown) => items.push(tool) } as any);
	return items;
}
const [tool] = tools();
function open(params: unknown = pair, controller = new AbortController(), keys = getKeybindings()) {
	let dialog: any;
	let completions = 0;
	const ui = {
		custom: (factory: Function) => new Promise(resolve => {
			dialog = factory({ terminal: { rows: 24 }, requestRender() {} }, theme, keys, (outcome: unknown) => {
				completions++;
				resolve(outcome);
			});
			dialog.focused = true;
		}),
	};
	const result = tool.execute("fixture", params, controller.signal, assert.fail, { ...main, ui });
	const send = (...keys: string[]) => keys.forEach(key => dialog.handleInput(key));
	const render = (width = 80) => dialog.render(width) as string[];
	return { dialog, result, send, render, controller, completions: () => completions };
}
const view = (details: unknown, expanded = false, isError = false) =>
	tool.renderResult({ details }, { expanded, isPartial: false }, theme, { isError }).render(120).join("\n");

test("one model-only sequential tool advertises the runtime limits", () => {
	assert.equal(tools().length, 1);
	assert.equal(tool.name, "AskUserQuestion");
	assert.equal(tool.executionMode, "sequential");
	assert.equal(tool.exposure, "model-only");
	const array = tool.parameters.properties.questions;
	const fields = array.items.properties;
	const option = fields.options.items.properties;
	assert.deepEqual([array.minItems, array.maxItems, fields.options.minItems, fields.options.maxItems], [1, limits.questions, 1, limits.options]);
	assert.deepEqual([fields.question.maxLength, fields.header.maxLength, option.label.maxLength, option.description.maxLength],
		[limits.question, limits.header, limits.label, limits.description]);
});

test("children cannot register or invoke a previously registered tool; headless, RPC and bad inputs never open UI", async () => {
	let opens = 0;
	const ui = { custom() { opens++; } };
	const denied = async (ctx: object, params: unknown = pair) => {
		const result = await tool.execute("id", params, undefined, assert.fail, { ...ctx, ui });
		assert.equal(result.isError, true);
		assert.equal(result.details.outcome, "error");
		assert.deepEqual(result.details.answers, []);
	};
	const old = process.env.PI_SUBAGENT_CHILD;
	try {
		process.env.PI_SUBAGENT_CHILD = "1";
		assert.deepEqual(tools(), []);
		await denied(main);
	} finally {
		if (old === undefined) delete process.env.PI_SUBAGENT_CHILD;
		else process.env.PI_SUBAGENT_CHILD = old;
	}
	for (const mode of ["print", "json", "rpc", undefined]) await denied({ mode, hasUI: true });
	await denied({ mode: "tui", hasUI: false });
	await denied(main, null);
	await denied(main, { questions: [q, { ...q, header: "x".repeat(21) }] });
	await denied(main, { questions: [{ ...q, multiSelect: "no" }] });
	assert.equal(opens, 0);
});

test("tool submits the reviewed answer only; Esc in a replacement editor preserves the previous draft", async () => {
	const run = open();
	run.send(tab, tab, enter);
	assert.match(run.render().join(" "), /before submitting/);
	run.send(down, down, enter, paste("FIRST"), enter, back, enter, paste("DISCARDED"), esc, tab);
	run.send(" ", "j", "j", enter, paste("ADDED"), enter, enter, "n", paste("SAVED"), enter);
	assert.equal(run.completions(), 0);
	run.send("n", paste("IGNORED"), esc, enter, enter);
	const { content, details } = await run.result;
	assert.equal(details.outcome, "submitted");
	assert.deepEqual(details.answers.map((a: any) => a.values), [["FIRST"], ["A", "ADDED"]]);
	assert.equal(details.note, "SAVED");
	assert.match(content[0].text, /A, ADDED/);
	assert.match(view(details, true), /Pick one/);
	assert.doesNotMatch(JSON.stringify({ details, content }), /DISCARDED|IGNORED/);
	assert.equal(run.completions(), 1);
	assert.equal(getEventListeners(run.controller.signal, "abort").length, 0);
});

for (const outcome of ["cancelled", "chat", "aborted"]) {
	test(`${outcome}: tool output contains no drafts and late input cannot resubmit`, async () => {
		const run = open();
		run.send(enter, " ", "j", "j", enter, paste("PRIVATE"), enter, enter, "n", paste("SECRET"), enter);
		assert.match(run.render().join(" "), /SECRET/);
		if (outcome === "chat") run.send(tab, "j", "j", "j", enter);
		else if (outcome === "aborted") {
			run.send("n", paste("UNSAVED"));
			run.controller.abort("RAW_ABORT");
		} else run.send(esc);
		run.send(enter, "n", " ", esc);
		const result = await run.result;
		assert.equal(result.details.outcome, outcome === "aborted" ? "cancelled" : outcome);
		assert.equal(result.details.cancelled, true);
		assert.deepEqual(result.details.answers, []);
		assert.ok(!("note" in result.details));
		assert.equal(result.details.chat, outcome === "chat" ? true : undefined);
		assert.equal(result.details.reason, outcome === "aborted" ? "aborted" : undefined);
		assert.ok(!result.isError);
		assert.doesNotMatch(JSON.stringify(result), /PRIVATE|SECRET|UNSAVED|RAW_ABORT|optionIndices/);
		assert.deepEqual(run.render(), []);
		assert.equal(run.completions(), 1);
	});
}

test("pre-abort, late abort and missing, incomplete or throwing UI never report success or echo diagnostics", async () => {
	const aborted = new AbortController();
	aborted.abort();
	const early = open(pair, aborted);
	assert.equal(early.dialog, undefined);
	assert.equal((await early.result).details.reason, "aborted");
	const late = open({ questions: [q] });
	late.send(enter);
	late.controller.abort();
	assert.equal((await late.result).details.reason, "aborted");
	for (const custom of [() => undefined, () => ({}), () => ({ outcome: "submitted", answers: [] }), () => { throw Error("PRIVATE"); }]) {
		const result = await tool.execute("id", pair, undefined, assert.fail, { ...main, ui: { custom } });
		assert.equal(result.isError, true);
		assert.equal(result.details.outcome, "error");
		assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
	}
});

test("a failed mount releases the editor, abort listener and late callbacks", async () => {
	const controller = new AbortController();
	let dialog: any;
	let completions = 0;
	const ui = { custom(factory: Function) {
		dialog = factory({ terminal: { rows: 24 }, requestRender() {} }, theme, getKeybindings(), () => completions++);
		for (const key of [down, down, enter, paste("PRIVATE")]) dialog.handleInput(key);
		throw Error("PRIVATE");
	} };
	const result = await tool.execute("id", pair, controller.signal, assert.fail, { ...main, ui });
	assert.equal(result.isError, true);
	assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
	assert.equal(getEventListeners(controller.signal, "abort").length, 0);
	dialog.handleInput(esc);
	controller.abort();
	assert.equal(completions, 0);
	assert.deepEqual(dialog.render(40), []);
});

test("historical views never render legacy cancelled drafts, unknown data or terminal controls", () => {
	const legacy = { questions: [q], answers: [{ header: "old", question: "Q", values: ["HIDDEN"] }], note: "SECRET", cancelled: true };
	for (const expanded of [true, false]) {
		assert.match(view(legacy, expanded), /Cancelled/);
		assert.match(view({ ...legacy, chat: true }, expanded), /Chat about this/);
		assert.doesNotMatch(view(legacy, expanded), /HIDDEN|SECRET/);
		assert.match(view({ ...legacy, cancelled: false }, expanded), /HIDDEN/);
		assert.match(view({ answers: [] }, expanded), /unknown/i);
		assert.match(view(undefined, expanded, true), /Error/);
	}
	for (const args of [undefined, { questions: [null] }, { questions: [{ header: 123 }] }, { questions: [{ ...q, header: "\x1b[2J" }] }]) {
		const text = tool.renderCall(args, theme).render(100).join(" ");
		assert.doesNotMatch(text, /\x1b/);
	}
});

test("printable cancel shortcuts remain text in editors; protocol key repeats cannot submit review", async () => {
	const bindings = getKeybindings();
	const keys = {
		matches: (data: string, id: string) => id === "tui.select.cancel" ? data === "q" : bindings.matches(data, id),
		getKeys: (id: string) => id === "tui.select.cancel" ? ["q"] : bindings.getKeys(id),
	};
	const run = open(pair, undefined, keys);
	run.send(enter, " ", enter, "n", "q", enter, "\x1b[13;1:2u");
	assert.equal(run.completions(), 0);
	run.send(enter);
	assert.equal((await run.result).details.note, "q");
});

test("narrow layout, long descriptions, paging, editor focus, cache invalidation and oversized paste", async () => {
	const first = { ...q, question: "方向？", options: [{ label: "指南针🧭", description: "地".repeat(480) + "END" }] };
	const run = open({ questions: [first] });
	const fits = () => {
		for (const width of [0, 1, 2, 3, 8, 18, 28, 40, 80]) {
			const lines = run.render(width);
			assert.ok(lines.every(line => visibleWidth(line) <= width), `overflow at ${width}`);
		}
	};
	fits();
	const initial = run.render(28);
	assert.equal(run.render(28), initial);
	run.dialog.invalidate();
	assert.notEqual(run.render(28), initial);
	assert.doesNotMatch(initial.join(""), /END/);
	for (let i = 0; i < 10; i++) { run.send("\x1b[6~"); run.render(28); }
	assert.match(run.render(28).join(""), /END/);
	run.send(enter);
	assert.equal(run.completions(), 0, "Enter cannot submit a row scrolled out of view");
	assert.match(run.render(28).join(""), /指南针/);
	run.send("j", enter, paste("中文🧭"));
	fits();
	if (host) assert.match(run.render().join(""), /_pi:c/);
	run.send(esc, enter, paste("a".repeat(2000) + "x"), enter);
	assert.match(run.render().join(""), /2000/);
	assert.equal(run.completions(), 0);
	run.send("\x7f", enter);
	assert.deepEqual((await run.result).details.answers[0].values, ["a".repeat(2000)]);
});
