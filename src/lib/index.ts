import { dev, building } from "$app/environment";

// Hugging Face in production; static/data in development, unless VITE_DATA=hf.
const production = !dev || import.meta.env.VITE_DATA === "hf";

export function generateParquetUrl(year: string, filename: string): string {
  if (production) {
    return `https://huggingface.co/datasets/fullthrottlef1/fullthrottle/resolve/main/${year}/${filename}.parquet?download=true`;
  } else {
    return `/data/${year}/${filename}.parquet`;
  }
}

export function generateJsonUrl(year: string, filename: string): string {
  if (production) {
    return `https://huggingface.co/datasets/fullthrottlef1/fullthrottle/resolve/main/${year}/${filename}.json?download=true`;
  } else {
    return `/data/${year}/${filename}.json`;
  }
}

export * from "./telemetry-issues";

