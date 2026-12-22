import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkdownContent } from "./MarkdownContent";

describe("MarkdownContent", () => {
  it("renders headings, bold text without raw asterisks, lists, code, and tables cleanly", () => {
    const sample = [
      "## Top Performing Interns",
      "",
      "**Aarav Sharma** leads with `4.85 / 5` average score.",
      "",
      "- **Excel**: 5.0",
      "- **SQL**: 4.7",
      "",
      "1. Reviewed weekly assignments",
      "2. Verified attendance",
      "",
      "| Intern | Average |",
      "| --- | --- |",
      "| Aarav Sharma | 4.85 |",
    ].join("\n");

    const { container } = render(<MarkdownContent content={sample} />);

    expect(screen.getByRole("heading", { level: 4, name: "Top Performing Interns" })).toBeInTheDocument();
    expect(container.querySelector("strong")?.textContent).toBe("Aarav Sharma");
    expect(container.querySelector("code")?.textContent).toBe("4.85 / 5");
    expect(container.textContent).not.toContain("**");
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(screen.getByRole("table")).toBeInTheDocument();
  });
});
