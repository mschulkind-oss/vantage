import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CardStatus } from "../lib/questionOwnership";
import { PlanningLifecycleBanner } from "./PlanningLifecycleBanner";

function bandFor(status: CardStatus, checking = false): HTMLElement {
  const { unmount } = render(
    <PlanningLifecycleBanner status={status} checking={checking} />,
  );
  const band = screen.getByTestId("lifecycle");
  unmount();
  return band;
}

describe("PlanningLifecycleBanner semantic tones", () => {
  it("normalizes emerald and violet borders onto the success and review roles", () => {
    expect(bandFor("Ruling recorded").className).toContain(
      "border-success-strong",
    );
    expect(bandFor("Compacted").className).toContain("border-review-strong");
  });

  it("keeps the dashed Checking border on its allowlisted slate pair", () => {
    const band = bandFor("Checking");
    expect(band.className).toContain("border-slate-500 dark:border-slate-400");
    expect(band.className).not.toContain("border-strong");
  });

  it("uses semantic text and surface roles for the band", () => {
    const band = bandFor("Open");
    expect(band.className).toContain("bg-surface-chrome");
    expect(band.className).toContain("text-primary");
    expect(band.className).toContain("border-strong");
  });
});
