/**
 * Regression guard for the read-only frontend/node_modules case (a review lane
 * mounts it read-only). Vite must not write its dependency cache or its bundled
 * config into node_modules, and Playwright's webServer must start Vite in a way
 * that honors that: `--configLoader runner` keeps Vite from bundling the config
 * into node_modules/.vite-temp, and VITE_CACHE_DIR moves the cache to the run's
 * own writable home.
 */
import { describe, expect, it } from "vitest";
import type { ConfigEnv, UserConfig } from "vite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("Vite cache location under a read-only node_modules", () => {
  it("honors VITE_CACHE_DIR for cacheDir", async () => {
    const previous = process.env.VITE_CACHE_DIR;
    process.env.VITE_CACHE_DIR = "/tmp/vantage-vite-cache-test";
    try {
      const { default: configFn } = await import("../../vite.config");
      const env: ConfigEnv = {
        mode: "test",
        command: "serve",
        isSsrBuild: false,
        isPreview: false,
      };
      const config = (await (
        configFn as (e: ConfigEnv) => UserConfig | Promise<UserConfig>
      )(env)) as UserConfig;
      expect(config.cacheDir).toBe("/tmp/vantage-vite-cache-test");
    } finally {
      if (previous === undefined) delete process.env.VITE_CACHE_DIR;
      else process.env.VITE_CACHE_DIR = previous;
    }
  });

  it("keeps Vite's default cacheDir when VITE_CACHE_DIR is unset", async () => {
    const previous = process.env.VITE_CACHE_DIR;
    delete process.env.VITE_CACHE_DIR;
    try {
      const { default: configFn } = await import("../../vite.config");
      const env: ConfigEnv = {
        mode: "test",
        command: "serve",
        isSsrBuild: false,
        isPreview: false,
      };
      const config = (await (
        configFn as (e: ConfigEnv) => UserConfig | Promise<UserConfig>
      )(env)) as UserConfig;
      expect(config.cacheDir).toBeUndefined();
    } finally {
      if (previous !== undefined) process.env.VITE_CACHE_DIR = previous;
    }
  });

  it("starts Vite with the runner config loader and a cache outside node_modules", () => {
    // Read as text: importing the config here would load Playwright inside the
    // jsdom environment, and the setup's request guard refuses that.
    const source = readFileSync(
      resolve(import.meta.dirname, "../../playwright.config.ts"),
      "utf8",
    );
    expect(source).toContain(
      "npm run dev -- --port 5201 --configLoader runner",
    );
    expect(source).toMatch(/VITE_CACHE_DIR:\s*join\(runHome, "\.vite"\)/);
  });
});
