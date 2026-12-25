import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serveFixture } from "./ownServer";
import { openWithIndex } from "./planningIndex";

// The Open Question hover card in a real browser: where it is placed, that its
// own body scrolls without dismissing it, and that it asks the server for
// nothing. jsdom lays nothing out, so OqPreviewLayer.test.tsx cannot say.
const here = path.dirname(fileURLToPath(import.meta.url));

test.describe("the Open Question hover card", () => {
  test.describe.configure({ mode: "serial" });
  serveFixture(path.join(here, "fixtures", "oq_preview"));

  const card = (page: Page) =>
    page.getByRole("group", { name: /^Preview of OQ-/ });

  for (const width of [1280, 375]) {
    test(`stays in the window, scrolls inside and moves nothing at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 640 });
      await openWithIndex(page, "/source.md");
      const link = page.getByRole("link", { name: "long one" });
      await link.scrollIntoViewIfNeeded();
      const before = await link.boundingBox();
      const asked: string[] = [];
      page.on("request", (r) => {
        if (r.url().includes("/api/")) asked.push(r.url());
      });

      await link.hover();
      await expect(card(page)).toBeVisible();
      expect(await link.boundingBox()).toEqual(before);
      const box = (await card(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(8);
      expect(box.x + box.width).toBeLessThanOrEqual(width - 8);
      expect(box.y).toBeGreaterThanOrEqual(8);
      expect(box.y + box.height).toBeLessThanOrEqual(640 - 8);

      const body = card(page).locator("[data-oq-preview-body]");
      await body.hover();
      await page.mouse.wheel(0, 120);
      await expect
        .poll(() => body.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(0);
      await expect(card(page)).toBeVisible();
      expect(asked).toEqual([]);

      await page.keyboard.press("Escape");
      await expect(card(page)).toBeHidden();
    });
  }

  // A press inside the card blurs whatever held focus. That must not close the
  // card, or the reader cannot select its text. jsdom moves no focus, so only a
  // browser can say this.
  for (const how of ["hover", "focus"] as const) {
    test(`a press and drag selecting text inside the card keeps it open, opened by ${how}`, async ({
      page,
    }) => {
      await openWithIndex(page, "/source.md");
      const link = page.getByRole("link", { name: "long one" });
      if (how === "hover") {
        await link.hover();
      } else {
        await link.focus();
      }
      await expect(card(page)).toBeVisible();
      const box = (await card(page).boundingBox())!;
      const from = { x: box.x + 16, y: box.y + box.height / 2 };
      const to = { x: box.x + box.width - 16, y: box.y + box.height - 12 };
      // One jump onto the card: a pointer crossing the page would leave the
      // card's grace period, which is the design, not what this test is about.
      await page.mouse.move(from.x, from.y, { steps: 1 });
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(300);
      await expect(card(page)).toBeVisible();
      const selected = await page.evaluate(
        () => window.getSelection()?.toString() ?? "",
      );
      expect(selected.length).toBeGreaterThan(0);
    });
  }

  test("a click on the link still follows it", async ({ page }) => {
    await openWithIndex(page, "/source.md");
    const link = page.getByRole("link", { name: "short one" });
    await link.hover();
    await expect(card(page)).toContainText("Short.");
    await link.click();
    await expect(page).toHaveURL(/\/target\.md#OQ-2$/);
    await expect(card(page)).toBeHidden();
  });
});
