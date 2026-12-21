import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const SCREENSHOT_DIR =
  process.env.E2E_SCREENSHOT_DIR || "test-results/unified-email-workspace";

test.describe("Unified Email Management Workspace", () => {
  test("opens Excel sheet, edits cell, previews dynamic placeholder, and checks responsive layout", async ({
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

    await page.getByRole("link", { name: "Learning", exact: true }).click();
    await page.waitForURL(/\/learning/);

    await expect(page.getByRole("heading", { name: "Excel Spreadsheet" })).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByRole("heading", { name: "Recipients" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Email Editor & Live Preview" })).toBeVisible();

    // Edit first Topic/Technology cell if present & verify instant live preview
    const subjectInput = page.getByLabel("Email subject");
    await subjectInput.fill("Weekly Plan Focus: {{Topic}}");
    const firstTopicInput = page.locator('input[aria-label="Row 1 Topic"]').first();
    if (await firstTopicInput.isVisible().catch(() => false)) {
      await firstTopicInput.fill("Live Edited SQL Joins");
      await expect(page.getByText("Weekly Plan Focus: Live Edited SQL Joins")).toBeVisible();
    }

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "email_workspace_1440.png"),
      fullPage: true,
    });

    for (const [label, w, h] of [
      ["1280", 1280, 800],
      ["1024", 1024, 768],
      ["768", 768, 1024],
      ["390", 390, 844],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(200);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `Horizontal overflow at ${label}px`).toBeFalsy();
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `email_workspace_${label}.png`),
      });
    }

    expect(consoleErrors).toEqual([]);
    expect(api500s).toEqual([]);
  });
});
