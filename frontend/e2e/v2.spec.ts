import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || "";

async function saveShot(page: Page, filename: string) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  expect(overflow).toBeFalsy();
}

async function signInDev(page: Page, email: string) {
  await page.goto("/");
  await expect(page.locator("#dev-email")).toBeVisible();
  await page.locator("#dev-email").fill(email);
  await page.getByRole("button", { name: "Sign in (Dev Mode)" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

test.describe("InternTrack V2 E2E & Visual Flows", () => {
  test("Manager end-to-end flows across desktop (1440/1366) & mobile (390) + Mentor isolation", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(String(err));
    });
    page.on("response", (resp) => {
      if (resp.status() >= 400) {
        serverErrors.push(`${resp.status()} ${resp.url()}`);
      }
    });

    // 1. Desktop 1440x900 — Sign in as Manager & verify Profile Avatar initials (Task 8)
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInDev(page, "manager.dev@example.com");
    await expect(page.getByText("Most leave taken")).toBeVisible();
    await expect(page.getByText("Top WFH")).toBeVisible();
    await expect(page.getByText("Top Scores")).toBeVisible();
    await expect(page.getByText("Mentors & Scoring Progress")).toBeVisible();
    await expect(page.locator(".recharts-wrapper, .recharts-surface")).toHaveCount(0);
    const accessBtnText = await page.getByRole("button", { name: "My access" }).innerText();
    expect(accessBtnText).not.toMatch(/^[A-Z]{2}\s+Manager\s+Manager$/);
    await assertNoHorizontalOverflow(page);
    await saveShot(page, "desktop_1440_dashboard.png");

    const nav = page.getByRole("navigation", { name: "Main navigation" });

    // 2. Interns page — Section-wise edit, Attendance Task 1, Mentors History edit, Overview Notes spacing
    await nav.getByRole("link", { name: "Interns", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Interns" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Export CSV/i })).toHaveCount(0);
    await expect(page.getByPlaceholder(/Quick jump/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open" }).first()).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.getByRole("button", { name: "Open" }).first().click();
    const profileModal = page.getByRole("dialog");
    await expect(profileModal).toBeVisible();
    await expect(profileModal.getByRole("button", { name: "Edit Overview" })).toBeVisible();
    await expect(profileModal.locator("div").filter({ hasText: /^Notes$/ }).first()).toBeVisible();
    await profileModal.getByRole("button", { name: "Attendance", exact: true }).click();
    await expect(profileModal.getByText(/Present .* working days/)).toBeVisible();
    await expect(profileModal.getByRole("button", { name: /Edit/i })).toHaveCount(0);
    await profileModal.getByRole("button", { name: "Mentors History", exact: true }).click();
    await expect(profileModal.getByRole("button", { name: "Edit Mentors" })).toBeVisible();
    await profileModal.getByRole("button", { name: "Edit Mentors" }).click();
    await expect(profileModal.getByText("First Mentor (Excel & SQL)", { exact: true })).toBeVisible();
    await profileModal.getByRole("button", { name: "Cancel" }).click();
    await expect(profileModal.getByRole("button", { name: "Edit Mentors" })).toBeVisible();
    await profileModal.getByRole("button", { name: "Scores", exact: true }).click();
    await expect(profileModal.getByText("Role Fit")).toBeVisible();
    await profileModal.getByRole("button", { name: "Close modal" }).click();

    // 3. Laptop 1366x768 — Shuffle Modal hides Previous Mentor in Phase 1 & enforces no-repeat in Phase 2
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole("button", { name: "Shuffle / Allocation" }).click();
    const shuffleDialog = page.getByRole("dialog", { name: "Mentor Shuffle & Allocation" });
    await expect(shuffleDialog).toBeVisible();
    await shuffleDialog.getByRole("button", { name: "Shuffle", exact: true }).click();
    await expect(shuffleDialog.getByRole("columnheader", { name: "New Mentor" })).toBeVisible();
    await expect(shuffleDialog.getByRole("columnheader", { name: "Previous Mentor" })).toHaveCount(0);
    await expect(shuffleDialog.getByRole("columnheader", { name: "Check" })).toHaveCount(0);
    await shuffleDialog.getByRole("button", { name: "Phase 2" }).click();
    await shuffleDialog.getByRole("button", { name: "Shuffle", exact: true }).click();
    await expect(shuffleDialog.getByRole("columnheader", { name: "Previous Mentor" })).toBeVisible();
    await expect(shuffleDialog.getByRole("columnheader", { name: "New Mentor" })).toBeVisible();
    await expect(shuffleDialog.getByText("Repeated", { exact: true })).toHaveCount(0);
    const approveBtn = shuffleDialog.getByRole("button", { name: "Approve" });
    await expect(approveBtn).toBeVisible();
    const approveBox = await approveBtn.boundingBox();
    expect(approveBox).not.toBeNull();
    expect((approveBox?.y ?? 9999) + (approveBox?.height ?? 0)).toBeLessThanOrEqual(768);
    await saveShot(page, "desktop_1366_shuffle_modal.png");
    await shuffleDialog.getByRole("button", { name: "Close modal" }).click();

    // 4. Desktop 1440x900 — Attendance page + detail drawer
    await page.setViewportSize({ width: 1440, height: 900 });
    await nav.getByRole("link", { name: "Attendance", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Attendance" })).toBeVisible();
    await expect(page.getByText("On Leave Today", { exact: true })).toBeVisible();
    await expect(page.getByText("WFH Today", { exact: true })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.locator("tbody tr").first().click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("tablist", { name: "Entry type filter" })).toBeVisible();
    await saveShot(page, "desktop_1440_attendance_drawer.png");
    await drawer.getByRole("button", { name: "Close panel" }).click();

    // 5. Scoring page — ConfirmDialog on Save changes + Scorecard tab
    await nav.getByRole("link", { name: "Scoring", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Scoring" })).toBeVisible();
    await page.getByRole("button", { name: /INT-/ }).first().click();
    await expect(page.getByText("Subject Scores (0 to 5)")).toBeVisible();
    const excelGroup = page.getByRole("group", { name: "Excel rating" });
    await expect(excelGroup).toBeVisible();
    const rating4 = excelGroup.getByRole("button", { name: "4", exact: true });
    const is4Selected = await rating4.evaluate((el) => el.className.includes("bg-primary"));
    await (is4Selected ? excelGroup.getByRole("button", { name: "3", exact: true }) : rating4).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    const submitConfirm = page.getByRole("alertdialog");
    await expect(submitConfirm).toBeVisible();
    await expect(submitConfirm.getByText(/Save scores for/i)).toBeVisible();
    await submitConfirm.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("tab", { name: "Scorecard", exact: true }).click();
    await expect(page.getByText("Weighted Totals & Ranking")).toBeVisible();
    await expect(page.getByText("Role fit is advisory only. The Manager decides.")).toBeVisible();
    await saveShot(page, "desktop_1440_scorecard.png");

    // 6. Users page — No Batch column, batch year under Intern role only, Deactivate mandatory note guard
    await page.getByRole("button", { name: "My access" }).click();
    await expect(page.getByRole("dialog", { name: "My access" })).toBeVisible();
    await page.getByRole("link", { name: "Manage Users" }).click();
    await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: /Batch/i })).toHaveCount(0);
    await expect(page.locator("tbody").getByText(/^202[0-9]$/)).toHaveCount(0);
    const deactivateBtn = page
      .locator("tbody tr", { hasText: "head@example.com" })
      .getByRole("button", { name: "Deactivate", exact: true });
    await expect(deactivateBtn).toBeVisible();
    await deactivateBtn.click();
    const deactivateDialog = page.getByRole("alertdialog");
    await expect(deactivateDialog).toBeVisible();
    const confirmDeactivate = deactivateDialog.getByRole("button", { name: "Deactivate user" });
    await expect(confirmDeactivate).toBeDisabled();
    await deactivateDialog.locator("#confirm-note-input").fill("Completed tenure");
    await expect(confirmDeactivate).toBeEnabled();
    await page.waitForTimeout(200);
    await saveShot(page, "desktop_1440_confirm_deactivate.png");
    await deactivateDialog.getByRole("button", { name: "Cancel" }).click();

    // 7. Learning page — Use Cases checkbox only (no On/Off text) & Input spacing verification (Task 3, 6)
    await nav.getByRole("link", { name: "Learning", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Learning" })).toBeVisible();
    await page.getByRole("tab", { name: "Use Cases", exact: true }).click();
    await expect(page.getByRole("tab", { name: "Library", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Assign", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Confirmed", exact: true })).toBeVisible();
    await expect(page.locator("tbody").getByText(/^On$|^Off$/)).toHaveCount(0);
    await saveShot(page, "desktop_1440_learning_usecases.png");

    // Verify input/textarea spacing across forms (~12px vertical, ~16px horizontal)
    await page.getByRole("button", { name: "AI Assistant" }).click();
    const aiTextarea = page.getByPlaceholder(/Ask about intern performance/i);
    await expect(aiTextarea).toBeVisible();
    const pad = await aiTextarea.evaluate((el) => {
      const s = window.getComputedStyle(el);
      return {
        pt: parseFloat(s.paddingTop),
        pb: parseFloat(s.paddingBottom),
        pl: parseFloat(s.paddingLeft),
        pr: parseFloat(s.paddingRight),
      };
    });
    expect(pad.pt).toBeGreaterThanOrEqual(11);
    expect(pad.pb).toBeGreaterThanOrEqual(11);
    expect(pad.pl).toBeGreaterThanOrEqual(15);
    expect(pad.pr).toBeGreaterThanOrEqual(15);
    await page.getByRole("button", { name: "Close panel" }).click();

    // 8. Mobile 390x844 — Zero horizontal overflow & slide-out navigation drawer
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("link", { name: "Dashboard" }).isVisible().catch(() => false);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await saveShot(page, "mobile_390_dashboard.png");
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await expect(page.getByRole("button", { name: "Close navigation" })).toBeVisible();
    await saveShot(page, "mobile_390_nav_drawer.png");
    await page.getByRole("button", { name: "Close navigation" }).click();
    await page.goto("/interns");
    await expect(page.getByRole("heading", { name: "Interns" })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.goto("/attendance");
    await expect(page.getByRole("heading", { name: "Attendance" })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 9. Mentor isolation — Top Scores & Scorecard hidden cleanly
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Sign out" }).first().click();
    await signInDev(page, "rohan.mentor@example.com");
    await expect(page.getByText("Top Scores")).toHaveCount(0);
    await nav.getByRole("link", { name: "Scoring", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Scoring" })).toBeVisible();
    await expect(page.getByText("Loading interns...")).toHaveCount(0);
    await page.getByRole("button", { name: /INT-/ }).first().click();
    await expect(page.getByText("Subject Scores (0 to 5)")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Scorecard", exact: true })).toHaveCount(0);
    await saveShot(page, "desktop_1440_mentor_scoring.png");

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
