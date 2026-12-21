import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || "test-results/refined-workflow";

test.describe("Refined Attendance, Role Fit Colours & Single-Page Week Configure", () => {
  test("verifies days-taken Attendance, Role Fit colours, and Weekly Plan -> Configure single-page flow", async ({
    page,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const consoleErrors: string[] = [];
    const api500s: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("response", (res) => {
      if (res.status() >= 500) api500s.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator("#dev-email").fill("admin.dev@example.com");
    await page.getByRole("button", { name: /Sign in \(Dev Mode\)/i }).click();
    await page.waitForSelector("nav", { timeout: 10000 });

    // 1. Attendance shows ONLY days taken (no 'of X days' or Working days so far)
    await page.getByRole("link", { name: "Attendance", exact: true }).click();
    await page.waitForURL(/\/attendance/);
    await expect(page.getByRole("columnheader", { name: "Leave taken" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "WFH taken" })).toBeVisible();
    await expect(page.getByText("Working days so far")).toHaveCount(0);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "01_attendance_days_taken.png") });

    // 2. Scoring Scorecard shows distinct Role Fit colours
    await page.getByRole("link", { name: "Scoring", exact: true }).click();
    await page.waitForURL(/\/scoring/);
    await page.getByRole("tab", { name: /Scorecard/i }).click();
    await expect(page.getByRole("columnheader", { name: /Role Fit/i })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02_scoring_role_fit_colours.png") });

    // 3. Learning -> Weekly Plan -> Configure single-page experience
    await page.getByRole("link", { name: "Learning", exact: true }).click();
    await page.waitForURL(/\/learning/);
    await expect(page.getByRole("tab", { name: "Weekly Plan" })).toBeVisible();
    await page.getByRole("button", { name: "Configure" }).first().click();
    await page.waitForURL(/\/learning\/weeks\/\d+/);
    await expect(page.getByRole("heading", { name: "Recipients" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Email Content & Preview" })).toBeVisible();
    await expect(page.getByText("Final Email Preview")).toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "03_week_configure_1440.png"),
      fullPage: true,
    });

    for (const [label, w, h] of [
      ["768", 768, 1024],
      ["390", 390, 844],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(200);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `Overflow at ${label}px`).toBeFalsy();
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `04_week_configure_${label}.png`),
      });
    }

    expect(consoleErrors).toEqual([]);
    expect(api500s).toEqual([]);
  });
});
