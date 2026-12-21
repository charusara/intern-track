import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime } from "./format";

describe("formatDate & formatDateTime (IST dd/mm/yy standard)", () => {
  it("formats ISO dates in Asia/Kolkata using DD/MM/YY slashes", () => {
    expect(formatDate("2026-10-29")).toBe("29/10/26");
    expect(formatDate("2026-01-05")).toBe("05/01/26");
    expect(formatDate(null)).toBe("—");
  });

  it("formats timestamps in Asia/Kolkata with DD/MM/YY slashes and lowercase am/pm", () => {
    expect(formatDateTime("2026-10-29T04:00:00Z")).toBe("29/10/26, 9:30 am");
    expect(formatDateTime(undefined)).toBe("—");
  });
});
