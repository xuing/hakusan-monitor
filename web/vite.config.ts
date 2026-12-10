import path from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Dev server proxies the API (incl. the SSE stream) to the Python backend.
export default defineConfig({
  // relative asset URLs: the same build serves at / and behind the /hakusan/ proxy
  base: "./",
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  server: {
    proxy: { "/api": { target: "http://127.0.0.1:8787", changeOrigin: true } },
  },
  // `npm test`: unit tests, plus the start-verdict properties at a fixed seed
  // so a run is repeatable (`npm run verify` explores new seeds)
  test: {
    projects: [
      { extends: true, test: { name: "unit", include: ["src/**/*.test.{ts,tsx}"] } },
      { extends: true, test: { name: "verify", include: ["src/verify/**/*.verify.ts"], testTimeout: 600_000,
                                env: { VERIFY_SEED: process.env.VERIFY_SEED ?? "1" } } },
    ],
  },
});
