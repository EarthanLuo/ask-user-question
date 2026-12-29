// Run with the installed Pi 1.12 bundle; PI_SMOKE_PTY optionally points to node-pty.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

const cli = process.argv[2];
assert.ok(cli, "Usage: node test/pi-smoke.mjs <installed dist/bundle/cli.js>");
const ptyPath = process.env.PI_SMOKE_PTY;
const pty = ptyPath && createRequire(import.meta.url)(resolve(ptyPath));
const dir = mkdtempSync(fileURLToPath(new URL(".pi-smoke-", import.meta.url)));
const extension = fileURLToPath(new URL("../", import.meta.url));
const tool = "AskUserQuestion";
const model = "smoke-main";
const narrow = 32, wide = 100, rows = 36;
const question = (header, text, labels, flags = {}) => ({
	header, question: text, options: labels.map((label) => ({ label })), allowOther: false, ...flags,
});
const draftCase = (name, outcome) => ({ name, outcome,
	drafts: [`DRAFT_${name}_CUSTOM_7Q`, `DRAFT_${name}_NOTE_9Z`],
	questions: [question("First", `${name}First?`, [`${name}Pick`]),
		question("Second", `${name}Second?`, [`${name}Default`], { allowOther: true })],
});
const submittedCustom = "SavedCustom_4R";
const cases = [
	{ name: "Submit", outcome: "submitted", note: "SavedNote_2M", questions: [
		question("Route", "RoutePrompt?", ["RouteInitial", "RouteEdited"]),
		question("Features", "MultiPrompt?", ["PickAlpha", "PickBeta", "PickGamma"], { multiSelect: true }),
		question("Custom", "CustomPrompt?", ["CustomDefault"], { allowOther: true }),
	] },
	draftCase("Cancel", "cancelled"),
	draftCase("Chat", "chat"),
	{ name: "Reload", outcome: "submitted", questions: [question("Final", "ReloadPrompt?", ["ReloadPick"])] },
	{ name: "Invalid", outcome: "error", questions: [question("Bad", "Invalid?", ["Same", " same "])] },
];
const expectedAnswers = [
	[[["RouteEdited"], [2]], [["PickAlpha", "PickGamma"], [1, 3]], [[submittedCustom], []]],
	[], [], [[["ReloadPick"], [1]]], [],
];
const prompt = (fixture) => `Run ${fixture.name} smoke fixture`;
const callId = (fixture) => `call_smoke_${fixture.name.toLowerCase()}`;
const done = (fixture) => `DONE_${fixture.name}_SMOKE`;
const text = (content) => typeof content === "string" ? content : content.map((part) => part.text ?? "").join("");
const requests = [];
let providerError;
const server = createServer(async (req, res) => {
	try {
		let raw = "";
		req.setEncoding("utf8");
		for await (const chunk of req) raw += chunk;
		const payload = JSON.parse(raw);
		const turn = requests.length;
		requests.push({ raw, payload });
		const fixture = cases[Math.floor(turn / 2)];
		const isCall = turn % 2 === 0;
		assert.ok(fixture, "Unexpected extra provider request");
		assert.equal(`${req.method} ${req.url}`, "POST /v1/chat/completions");
		assert.equal(req.headers.authorization, "Bearer synthetic");
		assert.equal(payload.model, model);
		assert.deepEqual(payload.tools.map((item) => item.function.name), [tool]);
		const last = payload.messages.at(-1);
		if (isCall) {
			assert.equal(last.role, "user");
			assert.equal(text(last.content), prompt(fixture));
		} else {
			assert.equal(last.role, "tool");
			assert.equal(last.tool_call_id, callId(fixture));
		}
		const delta = isCall ? { tool_calls: [{ index: 0, id: callId(fixture), type: "function", function: {
			name: tool, arguments: JSON.stringify({ questions: fixture.questions }),
		} }] } : { content: done(fixture) };
		res.writeHead(200, { "Content-Type": "text/event-stream" });
		for (const [part, finish_reason] of [[{ role: "assistant" }, null], [delta, null], [{}, isCall ? "tool_calls" : "stop"]]) {
			res.write(`data: ${JSON.stringify({ id: `fixture_${turn}`, object: "chat.completion.chunk", model, created: 1,
				choices: [{ index: 0, delta: part, finish_reason }] })}\n\n`);
		}
		res.end("data: [DONE]\n\n");
	} catch (error) {
		providerError ??= error;
		if (!res.headersSent) res.writeHead(500);
		res.end("Synthetic provider assertion failed");
	}
});

let terminal, exited, launchError, output = "";
const append = (data) => { output = (output + data).slice(-65_536); };
const plain = () => stripVTControlCharacters(output);
function launch(env, args) {
	if (pty) {
		const child = pty.spawn(process.execPath, args, { name: env.TERM, cols: narrow, rows, cwd: dir, env });
		child.onData(append);
		child.onExit(({ exitCode }) => { exited = exitCode; });
		return child;
	}
	// Keep Pi in interactive mode and deliver the same stdout resize event as a TTY.
	const shim = `
		import { pathToFileURL } from 'node:url';
		process.stdin.isTTY = process.stdout.isTTY = true;
		Object.assign(process.stdout, { columns: ${narrow}, rows: ${rows} });
		process.on('message', (columns) => {
			process.stdout.columns = columns;
			process.stdout.emit('resize');
		});
		await import(pathToFileURL(process.argv[1]).href);
	`;
	const child = spawn(process.execPath, ["--input-type=module", "-e", shim, ...args], {
		env, cwd: dir, stdio: ["pipe", "pipe", "pipe", "ipc"],
	});
	for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", append);
	child.on("exit", (code, signal) => { exited = code ?? signal; });
	child.on("error", (error) => { launchError = error; });
	child.stdin.on("error", (error) => { launchError ??= error; });
	return { write: (data) => child.stdin.write(data), resize: (columns) => child.send(columns), kill: () => child.kill() };
}

async function expect(...markers) {
	for (let i = 0; i < 300; i++) {
		if (providerError || launchError) throw providerError ?? launchError;
		const screen = plain().replace(/\s+/g, " ");
		if (markers.every((marker) => typeof marker === "string" ? screen.includes(marker) : marker.test(screen))) return;
		if (exited !== undefined) break;
		await wait(50);
	}
	throw new Error(`Missing ${markers.join(", ")} (exit=${exited}, requests=${requests.length}): ${plain().slice(-1500)}`);
}
async function keys(...parts) {
	output = "";
	for (const part of parts) {
		await wait(100);
		terminal.write(part);
	}
}
async function waitForExit() {
	for (let i = 0; i < 100 && exited === undefined && !launchError; i++) await wait(50);
}
const enter = "\r", esc = "\x1b", tab = "\t", left = "\x1b[D", right = "\x1b[C", space = " ";
const border = (width) => new RegExp(`(?<!─)─{${width}}(?!─)`);

try {
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const write = (file, value) => writeFileSync(join(dir, file), JSON.stringify(value));
	write("settings.json", { packages: [extension], retry: { enabled: false }, compaction: { enabled: false }, theme: "dark" });
	write("models.json", { providers: { smoke: {
		baseUrl: `http://127.0.0.1:${server.address().port}/v1`, api: "openai-completions", apiKey: "synthetic",
		models: [{ id: model }],
	} } });
	const env = { HOME: dir, USERPROFILE: dir, APPDATA: dir, LOCALAPPDATA: dir, XDG_CONFIG_HOME: dir,
		PI_CODING_AGENT_DIR: dir, PI_OFFLINE: "1", TERM: "xterm-256color", TEMP: dir, TMP: dir, TMPDIR: dir };
	for (const key of ["PATH", "SystemRoot", "COMSPEC", "WINDIR"]) if (process.env[key]) env[key] = process.env[key];
	terminal = launch(env, [resolve(cli), "--offline", "--no-approve",
		"--no-context-files", "--no-mcp", "--no-skills", "--no-prompt-templates", "--no-builtin-tools",
		"--model", `smoke/${model}`]);
	console.log(`Pi smoke (${pty ? "PTY" : "pipes"}), fixtures: ${dir}`);
	await expect(model);

	await keys(prompt(cases[0]), enter);
	await expect("RoutePrompt?", "Chat about this", border(narrow));
	output = "";
	terminal.resize(wide, rows);
	await expect(border(wide));
	await keys(enter);
	await expect("MultiPrompt?");
	await keys(tab);
	await expect("CustomPrompt?", "Other");
	await keys(right);
	await expect("Review", "Submit answers", "Cancel");
	await keys(enter);
	await expect("MultiPrompt?"); // An incomplete review cannot submit; it returns to the first gap.
	assert.equal(requests.length, 1, "Submitting with a gap must not reach the provider");
	await keys(left);
	await expect("RoutePrompt?");
	await keys("j", "k", "j", enter);
	await expect("MultiPrompt?");
	await keys(space, "j", space, space, "j", space, enter);
	await expect("CustomPrompt?");
	await keys("j", enter, submittedCustom, enter);
	await expect("Review", submittedCustom);
	await keys("n", cases[0].note, enter);
	await expect("Note", cases[0].note);
	await keys(enter);
	await expect(done(cases[0]));

	for (const fixture of cases.slice(1, 3)) {
		await keys(prompt(fixture), enter);
		await expect(`${fixture.name}First?`, `${fixture.name}Pick`);
		await keys(enter);
		await expect(`${fixture.name}Second?`);
		const [custom, note] = fixture.drafts;
		await keys("j", enter, custom, enter);
		await expect("Review", `${fixture.name}Pick`, custom);
		await keys("n", note, enter);
		await expect("Review", "Note", note);
		if (fixture.outcome === "chat") {
			await keys(left);
			await expect(`${fixture.name}Second?`, "Chat about this");
			await keys("j", "j", enter);
		} else {
			await keys(esc);
		}
		await expect(done(fixture));
	}

	await keys("/reload", enter);
	await expect("Reloaded");
	assert.equal(requests.length, 6, "/reload must not send a provider request");
	await keys(prompt(cases[3]), enter);
	await expect("ReloadPrompt?", "ReloadPick", "Chat about this");
	await keys(enter);
	await expect(done(cases[3]));
	await keys(prompt(cases[4]), enter);
	await expect("duplicate option label", done(cases[4]));
	await keys("/quit", enter);
	await waitForExit();
	assert.equal(exited, 0, "Pi did not exit cleanly after /quit");
	assert.equal(requests.length, cases.length * 2);

	const sessionsDir = join(dir, "sessions");
	const sessions = readdirSync(sessionsDir, { recursive: true }).filter((file) => file.endsWith(".jsonl"));
	assert.equal(sessions.length, 1, "Expected one persisted session across reload");
	const jsonl = readFileSync(join(sessionsDir, sessions[0]), "utf8");
	const entries = jsonl.trim().split("\n").map((line) => JSON.parse(line));
	const calls = entries.flatMap((entry) => entry.message?.role === "assistant"
		? entry.message.content.filter((block) => block.type === "toolCall" && block.name === tool).map((block) => ({ entry, block })) : []);
	const results = entries.filter((entry) => entry.message?.role === "toolResult" && entry.message.toolName === tool);
	assert.deepEqual(calls.map(({ block }) => block.id), cases.map(callId));
	assert.deepEqual(results.map(({ message }) => message.toolCallId), cases.map(callId));

	for (const [i, fixture] of cases.entries()) {
		const id = callId(fixture);
		const call = calls.find(({ block }) => block.id === id);
		const result = results.find(({ message }) => message.toolCallId === id);
		assert.equal(result.parentId, call.entry.id, `Session parent for ${id}`);
		assert.deepEqual(call.block.arguments, { questions: fixture.questions });
		const { details, content, isError } = result.message;
		assert.equal(isError, fixture.outcome === "error");
		const answers = expectedAnswers[i].map(([values, optionIndices], q) => ({
			header: fixture.questions[q].header, question: fixture.questions[q].question,
			values, optionIndices, wasCustom: optionIndices.length === 0,
		}));
		assert.equal(details.outcome, fixture.outcome);
		assert.deepEqual(details.answers, answers, `Unexpected answers for ${id}`);
		if (fixture.note) assert.equal(details.note, fixture.note);
		else assert.ok(!Object.hasOwn(details, "note"), `Unexpected note for ${id}`);
		assert.equal(details.cancelled, Boolean(fixture.drafts));
		if (fixture.drafts) {
			assert.deepEqual(details.questions, fixture.questions.map(q => ({ multiSelect: false, ...q })));
			assert.deepEqual(Object.keys(details).sort(), ["answers", "cancelled", ...(details.chat ? ["chat"] : []), "outcome", "questions"]);
		}
		if (fixture.outcome === "chat") assert.equal(details.chat, true);
		else assert.ok(!Object.hasOwn(details, "chat"), `Unexpected legacy chat field for ${id}`);

		const { messages } = requests[i * 2 + 1].payload;
		const wireCall = messages.at(-2);
		assert.equal(wireCall.role, "assistant");
		const [sent] = wireCall.tool_calls;
		assert.equal(sent.id, id);
		assert.equal(sent.function.name, tool);
		assert.deepEqual(JSON.parse(sent.function.arguments), call.block.arguments);
		const wireResult = text(messages.at(-1).content);
		assert.equal(wireResult, text(content), `Provider result for ${id}`);
		for (const answer of answers) assert.ok(wireResult.includes(answer.values.join(", ")), `Missing submitted answer for ${id}`);
		if (fixture.note) assert.ok(wireResult.includes(fixture.note));
		if (fixture.drafts) assert.ok(!wireResult.includes(fixture.questions[0].options[0].label), `Draft selection sent for ${id}`);
	}
	for (const marker of cases.flatMap((fixture) => fixture.drafts ?? [])) {
		assert.ok(!jsonl.includes(marker), "Draft in JSONL");
		assert.ok(requests.every(({ raw }) => !raw.includes(marker)), "Draft in provider request");
	}
	console.log(`Verified ${cases.length} paired JSONL results and ${requests.length} loopback requests across resize and /reload.`);
} catch (error) {
	console.error(error);
	process.exitCode = 1;
} finally {
	if (terminal && exited === undefined && !launchError) {
		try {
			terminal.kill();
			await waitForExit();
		} catch (error) {
			console.error("Pi teardown failed:", error);
			process.exitCode = 1;
		}
	}
	await new Promise((doneClosing) => {
		server.close(doneClosing);
		server.closeAllConnections();
	});
	// Windows node-pty can leave a native handle alive after its exit callback.
	if (pty) {
		await Promise.all([process.stdout, process.stderr].map((stream) => new Promise((flush) => stream.write("", flush))));
		process.exit(process.exitCode ?? 0);
	}
}
