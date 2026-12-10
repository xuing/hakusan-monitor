// Config for `npm run verify`: the start-verdict verification
// (src/verify/*.verify.ts) on new seeds; `npm test` runs it at seed 1.
// See .claude/skills/verify-start-verdict/SKILL.md.
import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

const { test: _projects, ...base } = viteConfig;
export default mergeConfig(base, defineConfig({
  test: {
    include: ["src/verify/**/*.verify.ts"],
    testTimeout: 600_000,
  },
}));
