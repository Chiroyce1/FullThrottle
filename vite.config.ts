/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import { sveltekit } from "@sveltejs/kit/vite";
import { sveltePhosphorOptimize } from "phosphor-svelte/vite";
import { defineConfig } from "vite";

export default defineConfig({
  // Both phosphor lines keep dev from compiling all 3,000 icons to use a few of them
  plugins: [tailwindcss(), sveltekit(), sveltePhosphorOptimize()],
  optimizeDeps: {
    exclude: ["phosphor-svelte"],
  },
  ssr: {
    noExternal: ["bits-ui"],
  },
  test: {
    // Playwright specs live in tests/visual and are run by `test:visual`
    include: ["src/**/*.test.ts"],
  },
});
