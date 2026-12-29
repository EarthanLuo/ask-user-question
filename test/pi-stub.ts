// Minimal host for the dependency-free suite. PI_MODULES runs the same tests with installed Pi packages.
export const Type = {
	Object: (properties: unknown, options: object = {}) => ({ type: "object", properties, ...options }),
	Array: (items: unknown, options: object) => ({ type: "array", items, ...options }),
	String: (options: object) => ({ type: "string", ...options }),
	Boolean: (options: object) => ({ type: "boolean", ...options }),
	Optional: (schema: unknown) => schema,
};
export const isKeyRepeat = (data: string) => data.includes(":2u");
export const Key = { escape: "\x1b", left: "\x1b[D", right: "\x1b[C", shift: () => "\x1b[Z", space: " " };
export const matchesKey = (data: string, key: string) => data === key;
const keys: Record<string, string> = {
	up: "\x1b[A", down: "\x1b[B", confirm: "\r", submit: "\r", cancel: "\x1b", tab: "\t", pageUp: "\x1b[5~", pageDown: "\x1b[6~",
};
export function getKeybindings() {
	return {
		matches: (data: string, id: string) => keys[id.split(".").pop()!] === (data === "\x1b[13;1:2u" ? "\r" : data),
		getKeys: (id: string) => [id.split(".").pop()],
	};
}
export const visibleWidth = (text: string) => [...text].length;
export const truncateToWidth = (text: string, width: number) => [...text].slice(0, width).join("");
export const wrapTextWithAnsi = (text: string, width: number) => text.match(new RegExp(`.{1,${width}}`, "gu")) ?? [];
export class Text {
	text: string;
	constructor(text: string) { this.text = text; }
	render() { return this.text.split("\n"); }
}
export class Editor {
	text = "";
	onSubmit?: (text: string) => void;
	setText(text: string) { this.text = text; }
	handleInput(data: string) {
		if (data === "\r") {
			const value = this.text;
			this.text = "";
			this.onSubmit?.(value);
		} else if (data === "\x7f") this.text = this.text.slice(0, -1);
		else this.text += data.replace(/\x1b\[20[01]~/g, "");
	}
	invalidate() {}
	render(width: number) { return wrapTextWithAnsi(this.text, width); }
}
