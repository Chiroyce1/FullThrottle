import { describe, expect, it } from "vitest";
import { abortQuietly } from "./parquet";

const state = (p: Promise<unknown>) =>
	Promise.race([
		p.then(
			() => "resolved",
			() => "rejected",
		),
		new Promise((r) => setTimeout(() => r("pending"), 20)),
	]);

// A range read that rejects the way fetch does when its signal aborts.
const abortable = (signal: AbortSignal) => ({
	byteLength: 8,
	slice: () =>
		new Promise<ArrayBuffer>((_, reject) =>
			signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
		),
});

describe("abortQuietly", () => {
	it("passes reads through", async () => {
		const file = { byteLength: 8, slice: (s: number, e = 8) => new ArrayBuffer(e - s) };
		expect((await abortQuietly(file, new AbortController().signal).slice(2, 6)).byteLength).toBe(4);
	});

	it("keeps real errors", async () => {
		const file = { byteLength: 8, slice: () => Promise.reject(new Error("HTTP 500")) };
		await expect(abortQuietly(file, new AbortController().signal).slice(0, 8)).rejects.toThrow("HTTP 500");
	});

	it("leaves reads pending after an abort instead of rejecting", async () => {
		const controller = new AbortController();
		const file = abortQuietly(abortable(controller.signal), controller.signal);
		const reads = [0, 1, 2].map(() => Promise.resolve(file.slice(0, 8)));
		controller.abort();
		expect(await Promise.all(reads.map(state))).toEqual(["pending", "pending", "pending"]);
	});

	it("without it, the same abort rejects every read", async () => {
		const controller = new AbortController();
		const file = abortable(controller.signal);
		const reads = [0, 1, 2].map(() => file.slice());
		controller.abort();
		expect(await Promise.all(reads.map(state))).toEqual(["rejected", "rejected", "rejected"]);
	});
});
