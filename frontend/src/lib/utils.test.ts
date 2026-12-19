import { describe, it, expect } from "vitest";
import { cn } from "./utils";

describe("cn utility", () => {
  it("merges class names", () => {
    expect(cn("foo", "bar")).toBe("foo bar");
  });

  it("handles conditional classes", () => {
    const condition = false;
    expect(cn("foo", condition && "bar", "baz")).toBe("foo baz");
  });

  it("handles undefined values", () => {
    expect(cn("foo", undefined, "bar")).toBe("foo bar");
  });

  it("merges tailwind classes correctly", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
  });

  it("handles arrays of classes", () => {
    expect(cn(["foo", "bar"])).toBe("foo bar");
  });

  it("handles objects with boolean values", () => {
    expect(cn({ foo: true, bar: false, baz: true })).toBe("foo baz");
  });
});

describe("cn utility keeps the semantic classes", () => {
  it("keeps a semantic text color alongside a font size", () => {
    expect(cn("text-sm", "text-muted")).toBe("text-sm text-muted");
    expect(cn("text-muted", "text-sm")).toBe("text-muted text-sm");
  });

  it("keeps a semantic ring color alongside a ring width", () => {
    expect(cn("ring-2", "ring-focus")).toBe("ring-2 ring-focus");
  });

  it("replaces one semantic text color with another, not a font size", () => {
    expect(cn("text-sm", "text-muted", "text-primary")).toBe(
      "text-sm text-primary",
    );
  });
});
