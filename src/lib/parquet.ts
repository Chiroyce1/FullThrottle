import { browser } from "$app/environment";
import type { CompoundType } from "$lib/types";

type Hyparquet = typeof import("hyparquet");

interface ParquetRuntime {
	parquetReadObjects: Hyparquet["parquetReadObjects"];
	asyncBufferFromUrl: Hyparquet["asyncBufferFromUrl"];
	cachedAsyncBuffer: Hyparquet["cachedAsyncBuffer"];
	compressors: typeof import("hyparquet-compressors").compressors;
}

let runtime: Promise<ParquetRuntime> | null = null;

export function getParquetRuntime(): Promise<ParquetRuntime> {
	if (!browser) {
		throw new Error("Parquet parsing is only supported in the browser runtime.");
	}
	runtime ??= Promise.all([import("hyparquet"), import("hyparquet-compressors")]).then(
		([h, c]) => ({
			parquetReadObjects: h.parquetReadObjects,
			asyncBufferFromUrl: h.asyncBufferFromUrl,
			cachedAsyncBuffer: h.cachedAsyncBuffer,
			compressors: c.compressors,
		}),
		(e) => {
			runtime = null;
			throw e;
		},
	);
	return runtime;
}

export const RACE_COLUMNS = [
	"session_time",
	"driver_number",
	"lap_number",
	"stint",
	"compound",
	"tyre_life",
	"track_status",
] as const;

export interface RaceRow {
	session_time: number;
	driver_number: number;
	lap_number: number;
	stint: number;
	compound: CompoundType;
	tyre_life: number;
	track_status: number;
}

// Reads only RACE_COLUMNS via range requests; falls back to one full download.
export async function loadRaceColumns(url: string, signal?: AbortSignal): Promise<RaceRow[]> {
	const { parquetReadObjects, asyncBufferFromUrl, cachedAsyncBuffer, compressors } =
		await getParquetRuntime();
	const columns = [...RACE_COLUMNS];
	try {
		// Resolve the HF redirect once so each range request skips it.
		const head = await fetch(url, { method: "HEAD", signal });
		const byteLength = Number(head.headers.get("content-length"));
		if (!head.ok || !byteLength) throw new Error(`HEAD ${head.status}`);
		const file = cachedAsyncBuffer(
			await asyncBufferFromUrl({ url: head.url, byteLength, requestInit: { signal } }),
		);
		return (await parquetReadObjects({ file, columns, compressors })) as RaceRow[];
	} catch (e) {
		if (signal?.aborted) throw e;
		console.warn("Range read failed, downloading the whole file.", e);
		const res = await fetch(url, { signal });
		if (!res.ok) throw new Error(`Failed to fetch ${url}`);
		const file = await res.arrayBuffer();
		return (await parquetReadObjects({ file, columns, compressors })) as RaceRow[];
	}
}
