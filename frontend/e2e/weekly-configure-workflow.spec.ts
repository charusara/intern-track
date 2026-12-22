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

    // Top Scores link on Dashboard opens Scoring directly on Scorecard tab
    await page.getByRole("link", { name: "Top Scores" }).click();
    await page.waitForURL(/\/scoring\?tab=scorecard/);
    await expect(page.getByText(/Weighted Totals & Ranking/i)).toBeVisible();

    // 0. Intern Overview removes Status History & Attendance shows total duration + Leave/WFH figures
    await page.getByRole("link", { name: "Interns", exact: true }).click();
    await page.waitForURL(/\/interns/);
    await page.getByRole("button", { name: "Open" }).first().click();
    await expect(page.getByRole("button", { name: "Mentors History", exact: true })).toBeVisible();
    await expect(page.getByText("Status History")).toHaveCount(0);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "00_intern_overview.png") });
    await expect(page.getByRole("button", { name: /^Attendance$/i })).toBeVisible();
    await page.getByRole("button", { name: /^Attendance$/i }).click();
    await expect(page.getByText(/Present .* working days/)).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Date", exact: true })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Type", exact: true })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Reason", exact: true })).toBeVisible();
    await expect(page.getByText("Total Days Since Joining")).toHaveCount(0);
    await expect(page.getByText("Share of Duration")).toHaveCount(0);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "00b_intern_attendance.png") });
    await page.getByRole("button", { name: "Close modal" }).click();

    // 1. Attendance shows Total days plus Leave taken & WFH taken (no percentages or Working days so far)
    await page.getByRole("link", { name: "Attendance", exact: true }).click();
    await page.waitForURL(/\/attendance/);
    await expect(page.getByRole("columnheader", { name: "Total days" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Leave taken" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "WFH taken" })).toBeVisible();
    await expect(page.getByText("Working days so far")).toHaveCount(0);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "01_attendance_days_taken.png") });

    // 2. Scoring Scorecard shows dot-free Role Fit colours + search, department & weightage filters
    await page.getByRole("link", { name: "Scoring", exact: true }).click();
    await page.waitForURL(/\/scoring/);
    await page.getByRole("tab", { name: /Scorecard/i }).click();
    await expect(page.getByRole("columnheader", { name: /Role Fit/i })).toBeVisible();
    await expect(page.getByLabel("Search scorecard interns")).toBeVisible();
    await expect(page.getByRole("button", { name: "Power BI" })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02_scoring_role_fit_colours.png") });

    // 3. Learning -> Excel Workbook tab restored & Configure opens clean single-space composer with on-demand Preview
    await page.getByRole("link", { name: "Learning", exact: true }).click();
    await page.waitForURL(/\/learning/);
    await expect(page.getByRole("tab", { name: "Weekly Plan" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Excel Workbook" })).toBeVisible();

    await page.getByRole("tab", { name: "Excel Workbook" }).click();
    await expect(page.getByRole("heading", { name: "Excel Workbook" })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02b_excel_workbook_tab.png") });
    await page.getByRole("tab", { name: "Weekly Plan" }).click();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02d_weekly_plan_table.png") });

    // Clicking the Status badge on Weekly Plan opens a short status/delivery popup
    await page.getByRole("button", { name: "View Week 1 status details" }).click();
    const statusPopup = page.getByRole("dialog", { name: /Week 1 Email Status/i });
    await expect(statusPopup).toBeVisible();
    await expect(statusPopup.getByText(/Sent to \d+ recipient\(s\)|No email has been scheduled/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02e_weekly_status_popup.png") });
    await statusPopup.getByRole("button", { name: "Close", exact: true }).click();

    // Clicking a week row shows the topics covered under that week first
    await page.getByText("Week 1", { exact: true }).first().click();
    const topicsModal = page.getByRole("dialog");
    await expect(topicsModal).toBeVisible();
    await expect(topicsModal.getByText("SQL DDL Commands")).toBeVisible();
    await expect(topicsModal.getByRole("button", { name: /Configure Email/i })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02c_week_topics_modal.png") });
    await topicsModal.getByRole("button", { name: "Close modal" }).click();

    await page.getByRole("button", { name: "Configure" }).first().click();
    await expect(page).toHaveURL(/\/learning/);
    const modal = page.getByRole("dialog");
    await expect(modal).toBeVisible();
    await expect(modal.getByLabel("Email subject")).toBeVisible();
    await expect(modal.getByLabel("Email body")).toBeVisible();
    await expect(modal.getByRole("button", { name: /Preview Email/i })).toBeVisible();
    await expect(modal.getByRole("button", { name: /View Excel Sheet/i })).toBeVisible();
    const nextWeekBtn = modal.getByRole("button", { name: "Next week" });
    if (await nextWeekBtn.isEnabled()) {
      await nextWeekBtn.click();
      await expect(modal.getByText(/Week 2:/i).first()).toBeVisible();
      await expect(modal.getByLabel("Email body")).toBeVisible();
    }

    await expect(modal.getByText(/Pre-Induction · SQL/i)).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "03_week_configure_1440.png"),
      fullPage: true,
    });

    // View topic details opens as a dedicated popup modal (not inline under Subject)
    await modal.getByRole("button", { name: /View topic details/i }).click();
    const topicPopup = page.getByRole("dialog").last();
    await expect(topicPopup).toBeVisible();
    await expect(topicPopup.getByText(/Null handling|Window Functions/i).first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03c_week2_topics_popup.png") });
    await topicPopup.getByRole("button", { name: "Close modal" }).click();

    // Open cumulative View Excel Sheet popup and verify separate Pre-Induction and SQL tabs
    await modal.getByRole("button", { name: /View Excel Sheet/i }).click();
    const excelPopup = page.getByRole("dialog", { name: "Learning_Material.xlsx" });
    await expect(excelPopup).toBeVisible();
    await expect(excelPopup.getByRole("button", { name: /Pre-Induction/i })).toBeVisible();
    const sqlSheetBtn = excelPopup.getByRole("button", { name: /^SQL\s*\(/i });
    await expect(sqlSheetBtn).toBeVisible();
    await sqlSheetBtn.click();
    await expect(excelPopup.getByText(/Window Functions|Null handling/i).first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03b_week2_excel_sheets_modal.png") });
    await excelPopup.getByRole("button", { name: "Close modal" }).click();

    // Standard Send Test Email modal prompt & centered error popup check
    await modal.getByRole("button", { name: /^Send Test$/i }).click();
    const sendTestPopup = page.getByRole("dialog", { name: "Send Test Email" });
    await expect(sendTestPopup).toBeVisible();
    await sendTestPopup.getByLabel(/Send test email to/i).fill("head@example.com");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03d_send_test_modal.png") });
    await sendTestPopup.getByRole("button", { name: "Send Test Email" }).click();
    const errPopup = page.getByRole("alertdialog");
    await expect(errPopup).toBeVisible();
    await expect(errPopup.getByText("Test placeholder email cannot receive mail")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03e_send_test_error_popup.png") });
    await errPopup.getByRole("button", { name: "Close", exact: true }).click();
    await sendTestPopup.getByRole("button", { name: "Cancel" }).click();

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
