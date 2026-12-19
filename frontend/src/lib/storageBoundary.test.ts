import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Web storage belongs to `src/lib/preferences.ts` alone.
 *
 * Oxlint's `no-restricted-globals` catches bare `localStorage` and
 * `sessionStorage` identifiers; this test closes the remaining member-access
 * spellings (`window.localStorage`, `globalThis.localStorage`,
 * `window["localStorage"]`, and the `sessionStorage` equivalents) across
 * production frontend source files.
 */
const STORAGE_MEMBER_PATTERN =
  /(?:\.\s*(?:localStorage|sessionStorage)\b|\[\s*["'`](?:localStorage|sessionStorage)["'`]\s*\])/;

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (
      /\.(?:ts|tsx)$/.test(entry.name) &&
      !/\.test\.(?:ts|tsx)$/.test(entry.name)
    ) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

describe("web storage boundary", () => {
  it("routes all localStorage and sessionStorage member accesses through src/lib/preferences.ts", () => {
    const srcRoot = resolve(__dirname, "..");
    const violations: string[] = [];

    for (const file of collectSourceFiles(srcRoot)) {
      const rel = relative(srcRoot, file).replace(/\\/g, "/");
      if (rel === "lib/preferences.ts") continue;

      const lines = stripComments(readFileSync(file, "utf8")).split("\n");
      lines.forEach((line, idx) => {
        if (STORAGE_MEMBER_PATTERN.test(line)) {
          violations.push(`src/${rel}:${idx + 1}: ${line.trim()}`);
        }
      });
    }

    expect(
      violations,
      "Use readPreference/writePreference/clearPreference/subscribePreference from src/lib/preferences.ts — a preference read here would not follow the reader to another tab.",
    ).toEqual([]);
  });

  it("catches all member-access spellings in its own matcher", () => {
    expect(
      STORAGE_MEMBER_PATTERN.test("window.localStorage.getItem('x')"),
    ).toBe(true);
    expect(
      STORAGE_MEMBER_PATTERN.test("globalThis.sessionStorage.setItem('x','1')"),
    ).toBe(true);
    expect(
      STORAGE_MEMBER_PATTERN.test('window["localStorage"].removeItem("x")'),
    ).toBe(true);
    expect(
      STORAGE_MEMBER_PATTERN.test("window['sessionStorage'].clear()"),
    ).toBe(true);
    expect(STORAGE_MEMBER_PATTERN.test('obj["anythingElse"]')).toBe(false);
    expect(STORAGE_MEMBER_PATTERN.test("readPreference('theme')")).toBe(false);
  });
});
