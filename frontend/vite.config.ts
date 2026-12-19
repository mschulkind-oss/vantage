import type { Plugin } from "vite";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { createRequire } from "node:module";
import path from "path";
import { planningScannerId } from "./src/planningScan/scannerId";
import { releaseFrom } from "./src/lib/viewerRelease";

/**
 * Drop legacy font formats (.ttf, .woff) from the build.
 * Modern browsers all support .woff2 which is smaller.
 * KaTeX CSS lists fallback formats that we don't need.
 */
function dropLegacyFonts(): Plugin {
  return {
    name: "drop-legacy-fonts",
    generateBundle(_options, bundle) {
      for (const key of Object.keys(bundle)) {
        if (/\.(ttf|woff)$/.test(key) && !/\.woff2$/.test(key)) {
          delete bundle[key];
        }
      }
    },
  };
}

/**
 * Vendor chunking, as a function because Rollup 5 (via Vite 8) removed the
 * object form this used to use.
 *
 * The object form took `{ "vendor-react": ["react", ...] }` and did the id
 * matching itself. The function gets a resolved module id instead, so the
 * matching is ours: a package owns a chunk when the id sits under its
 * directory in node_modules. The trailing slash is load-bearing — without it
 * `react` would also claim `react-dom` and `react-router-dom`.
 *
 * One npm workspace means one hoisted node_modules at the repo root, so these
 * ids look like `<root>/node_modules/react/index.js` no matter which workspace
 * pulled them in.
 */
const VENDOR_CHUNKS: Record<string, string[]> = {
  "vendor-react": ["react", "react-dom", "react-router-dom"],
  "vendor-katex": ["katex"],
  "vendor-markdown": [
    "react-markdown",
    "remark-gfm",
    "remark-math",
    "rehype-raw",
    "rehype-slug",
    "rehype-highlight",
    "rehype-katex",
  ],
};

function manualChunks(id: string): string | undefined {
  if (!id.includes("node_modules")) return undefined;
  for (const [chunk, packages] of Object.entries(VENDOR_CHUNKS)) {
    if (packages.some((pkg) => id.includes(`node_modules/${pkg}/`))) {
      return chunk;
    }
  }
  return undefined;
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const envDir = path.resolve(import.meta.dirname, "..");
  const env = loadEnv(mode, envDir, "");
  const port = parseInt(env.VITE_PORT || "8201");
  const repoRoot = path.resolve(import.meta.dirname, "..");

  return {
    plugins: [react(), dropLegacyFonts(), planningScannerId({ repoRoot })],
    define: {
      // The Vantage release this bundle is, which the review payload names
      // (src/lib/viewerRelease.ts). Only a release's builders set
      // VANTAGE_RELEASE: publish.yml and `just release`. Any other build bakes
      // in "", a development build, whose payload names no release.
      __VANTAGE_RELEASE__: JSON.stringify(
        releaseFrom(process.env.VANTAGE_RELEASE) ?? "",
      ),
    },
    // The planning scan worker (src/planningScan/worker.ts): a module worker,
    // bundled with an instance of the scanner-id plugin of its own, which
    // serves it the id and fails a build whose worker bundle holds code the id
    // does not hash (docs/reference/planning-index.md §11.2). Rolldown
    // takes the plugins as a function, one fresh set per worker bundle.
    worker: {
      format: "es",
      plugins: () => [planningScannerId({ repoRoot, guard: true })],
    },
    envDir: envDir,
    // Overridden by the Playwright webServer (playwright.config.ts) so the cache
    // never lands in a read-only node_modules. Unset, Vite keeps its default.
    cacheDir: process.env.VITE_CACHE_DIR || undefined,
    resolve: {
      dedupe: ["react", "react-dom"],
      // Resolve the in-repo vantage-md package to its TypeScript source, not
      // its built dist/. Vite/esbuild compiles the TS on the fly, so editing
      // the package is picked up instantly with HMR and no separate build
      // step. dist/ is only produced at `npm publish` time (prepublishOnly).
      alias: [
        // The planning index is published as `vantage-md/planning`; the alias
        // keeps the app's dev build on the source, so a change to the model is
        // visible without a package build.
        {
          find: /^vantage-md\/planning$/,
          replacement: path.resolve(
            import.meta.dirname,
            "../packages/vantage-md/src/planning/index.ts",
          ),
        },
        {
          find: /^vantage-md\/react$/,
          replacement: path.resolve(
            import.meta.dirname,
            "../packages/vantage-md/src/react.ts",
          ),
        },
        {
          find: /^vantage-md$/,
          replacement: path.resolve(
            import.meta.dirname,
            "../packages/vantage-md/src/index.ts",
          ),
        },
        // micromark decodes character references with this package, whose
        // "browser" build does it through `document` at import time. The
        // planning scan worker has no `document`, and in dev it shares the
        // page's pre-bundled dependencies, so one build has to serve both: the
        // package's own "worker" and "default" one, a lookup table, which is
        // what vantage-check already runs. So the worker, the viewer and the
        // checker decode references alike (docs/reference/planning-index.md §10.1).
        {
          find: /^decode-named-character-reference$/,
          replacement: createRequire(import.meta.url).resolve(
            "decode-named-character-reference",
          ),
        },
      ],
    },
    build: {
      // The heavy diagram/markdown libs are lazy-loaded separate chunks and the
      // app is served locally, so large chunks are fine here. Silence the nudge.
      chunkSizeWarningLimit: 2000,
      rollupOptions: {
        output: {
          manualChunks,
        },
      },
    },
    server: {
      port: port,
      proxy: {
        "/api": {
          target: process.env.VITE_API_TARGET || "http://localhost:8200",
          changeOrigin: true,
        },
        "/api/ws": {
          target: process.env.VITE_WS_TARGET || "ws://localhost:8200",
          ws: true,
        },
      },
    },
  };
});
