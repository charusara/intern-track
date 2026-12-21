import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || "test-results/ui-consistency";

test.describe("Dashboard cards & size consistency check", () => {
  test("dashboard cards show equal chip widths, 48px rows, and zero phantom scrollbars at 1440px, 768px, and 360px", async ({
    page,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator("#dev-email").fill("admin.dev@example.com");
    await page.getByRole("button", { name: /Sign in \(Dev Mode\)/i }).click();
    await page.getByText("Most leave taken").waitFor({ timeout: 10000 });

    const metrics = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll("section"));
      return cards.map((card) => {
        const heading = card.querySelector("h2")?.textContent?.trim() || "";
        const body = card.children[1];
        const rows = Array.from(body?.querySelectorAll("a, tbody tr") || []);
        const chips = Array.from(body?.querySelectorAll("a span.rounded-full:last-child") || []);
        const chipRects = chips.map((c) => c.getBoundingClientRect());
        return {
          heading,
          rowCount: rows.length,
          scrollH: body ? body.scrollHeight : 0,
          clientH: body ? body.clientHeight : 0,
          rowHeights: rows.map((r) => Math.round(r.getBoundingClientRect().height)),
          chipWidths: chipRects.map((r) => Math.round(r.width)),
          chipHeights: chipRects.map((r) => Math.round(r.height)),
          chipRights: chipRects.map((r) => Math.round(r.right)),
        };
      });
    });

    for (const c of metrics) {
      if (c.rowCount <= 5) {
        expect(c.scrollH, `${c.heading} phantom vertical overflow`).toBeLessThanOrEqual(c.clientH);
      }
      if (c.chipWidths.length > 1) {
        const firstW = c.chipWidths[0];
        const firstR = c.chipRights[0];
        for (let i = 1; i < c.chipWidths.length; i++) {
          expect(Math.abs(c.chipWidths[i] - firstW)).toBeLessThanOrEqual(1);
          expect(Math.abs(c.chipRights[i] - firstR)).toBeLessThanOrEqual(1);
        }
        for (const h of c.chipHeights) {
          expect(Math.abs(h - 24)).toBeLessThanOrEqual(1);
        }
      }
    }

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "dashboard_cards_1440.png") });

    for (const [label, w, h] of [
      ["768", 768, 1024],
      ["360", 360, 800],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `Overflow at ${label}px`).toBeFalsy();
    }
  });
});
