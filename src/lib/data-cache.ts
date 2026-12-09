import { dev } from "$app/environment";

const CACHE_NAME = "parquet";
// ~8 races or ~3 full weekends; well under browser per-origin quotas.
const MAX_BYTES = 200 * 1024 * 1024;

export type CacheStatus = "hit" | "miss" | "stale" | "off";

export interface CachedBytes {
	buffer: ArrayBuffer;
	cache: CacheStatus;
}

async function openCache(): Promise<Cache | null> {
	if (dev || typeof caches === "undefined") return null;
	try {
		return await caches.open(CACHE_NAME);
	} catch {
		return null;
	}
}

async function download(url: string, signal?: AbortSignal): Promise<Response> {
	const res = await fetch(url, { signal });
	if (!res.ok) throw new Error(`Failed to fetch ${url}`);
	return res;
}

// HF redirects to a signed CDN URL; its ETag is the file's content hash.
async function remoteEtag(url: string, signal?: AbortSignal): Promise<string | null> {
	const res = await fetch(url, { method: "HEAD", signal });
	return res.ok ? res.headers.get("etag") : null;
}

// Evicts oldest files (keys() is in insertion order) until `incoming` more bytes fit.
async function makeRoom(cache: Cache, url: string, incoming: number) {
	await cache.delete(url);
	const keys = await cache.keys();
	const sizes = await Promise.all(
		keys.map(async (k) => Number((await cache.match(k))?.headers.get("content-length") ?? 0)),
	);
	let total = sizes.reduce((a, b) => a + b, incoming);
	for (let i = 0; i < keys.length && total > MAX_BYTES; i++) {
		await cache.delete(keys[i]);
		total -= sizes[i];
	}
}

async function store(cache: Cache, url: string, buffer: ArrayBuffer, etag: string) {
	await makeRoom(cache, url, buffer.byteLength);
	await cache.put(
		url,
		new Response(buffer, {
			headers: { etag, "content-length": String(buffer.byteLength) },
		}),
	);
}

async function readCached(cached: Response): Promise<ArrayBuffer | null> {
	try {
		return await cached.arrayBuffer();
	} catch {
		return null;
	}
}

/** Fetch a file's bytes, served from the Cache API while its ETag still matches. */
export async function fetchBytes(url: string, signal?: AbortSignal): Promise<CachedBytes> {
	const cache = await openCache();
	if (!cache) return { buffer: await (await download(url, signal)).arrayBuffer(), cache: "off" };

	let cached: Response | undefined;
	try {
		cached = await cache.match(url);
	} catch {
		cached = undefined;
	}

	let etag: string | null = null;
	if (cached) {
		try {
			etag = await remoteEtag(url, signal);
		} catch (e) {
			if (signal?.aborted) throw e;
		}
		// No usable ETag (offline, rate limited): trust the cached copy.
		if (!etag || etag === cached.headers.get("etag")) {
			const buffer = await readCached(cached);
			if (buffer) return { buffer, cache: "hit" };
		}
	}

	const res = await download(url, signal);
	const buffer = await res.arrayBuffer();
	etag = res.headers.get("etag") ?? etag;
	if (etag) store(cache, url, buffer, etag).catch(() => cache.delete(url).catch(() => {}));
	return { buffer, cache: cached ? "stale" : "miss" };
}
