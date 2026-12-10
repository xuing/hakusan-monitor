import { mergeConfig, type Plugin } from "vite";
import viteConfig from "./vite.config.ts";

// The agy frontend (src/v2): its own page and entry, built into dist-agy/,
// which the backend mounts at HM_ALT_UI_PATH (default /agy). Its entry is
// agy-*.js, so stale-build.ts (keyed on index-*.js, the classic build's hash
// the backend reports) never reloads it onto the classic build.
const indexHtml: Plugin = {
  name: "agy-index-html",
  enforce: "post",
  generateBundle(_, bundle) {
    const page = bundle["agy.html"];
    if (page) page.fileName = "index.html";
  },
};

const { test: _projects, ...base } = viteConfig;
export default mergeConfig(base, {
  plugins: [indexHtml],
  build: {
    outDir: "dist-agy",
    rollupOptions: { input: "agy.html" },
  },
});
