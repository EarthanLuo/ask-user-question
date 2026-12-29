export function isChildProcess(env: Record<string, string | undefined> = process.env): boolean {
	return env.PI_SUBAGENT_CHILD === "1";
}

/** User dialogs belong to the visible main TUI session only. */
export function canAskUser(ctx: { mode?: string; hasUI?: boolean } | undefined): boolean {
	return !isChildProcess() && ctx?.mode === "tui" && ctx.hasUI === true;
}
