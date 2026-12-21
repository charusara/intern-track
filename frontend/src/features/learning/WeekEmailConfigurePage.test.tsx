import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmProvider } from "../../components/ConfirmDialog";
import { RoleFitBadge } from "../../components/StatusBadge";
import * as apiModule from "../../lib/api";
import { WeekEmailConfigurePage } from "./WeekEmailConfigurePage";

vi.mock("../../lib/auth", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Dev Head", email: "head@example.com", role: "head", is_active: true },
    loading: false,
    authConfig: null,
    loginWithGoogleToken: vi.fn(),
    loginDev: vi.fn(),
    logout: vi.fn(),
  }),
  isHeadOrManager: () => true,
}));

describe("WeekEmailConfigurePage & RoleFitBadge", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders distinct semantic token colours without leading dots for DE, Power BI, and Data Science", () => {
    const { container } = render(
      <div>
        <RoleFitBadge role="Data Engineering" />
        <RoleFitBadge role="Power BI" />
        <RoleFitBadge role="Data Science" />
      </div>
    );
    const html = container.innerHTML;
    expect(html).toContain("bg-role-de-soft");
    expect(html).toContain("bg-role-pbi-soft");
    expect(html).toContain("bg-role-ds-soft");
    expect(html).not.toContain("h-1.5 w-1.5");
  });

  it("manages recipients inline, edits dynamic weekly content, previews, and saves schedule on one page", async () => {
    let savedList = [
      {
        id: 11,
        name: "Mentor Lead",
        email: "mentor.lead@example.com",
        recipient_type: "head",
        is_active: true,
        created_at: "2026-10-01T00:00:00Z",
      },
    ];

    vi.spyOn(apiModule.api, "get").mockImplementation(async (path: string) => {
      if (path.startsWith("/people/batches")) {
        return [
          {
            id: 1,
            name: "2026 Batch",
            programme_year: 2026,
            start_date: "2026-10-05",
            end_date: "2027-04-05",
            is_active: true,
            is_current: true,
            created_at: "2026-10-01T00:00:00Z",
          },
        ] as never;
      }
      if (path.startsWith("/learning-plan/weeks/2/attachment/preview")) {
        return {
          filename: "Learning_Material.xlsx",
          mime_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          estimated_size: 4096,
          through_week: 2,
          has_content: true,
          skip_reason: null,
          included_weeks: [],
        } as never;
      }
      if (path.startsWith("/learning-plan/weeks/2")) {
        return {
          id: 2,
          week_number: 2,
          title: "SQL Filtering & Joins",
          week_start_date: "2026-10-12",
          working_days: ["2026-10-12"],
          technologies: "SQL",
          learning_objectives: "Master multi-table joins.",
          study_instructions: "Practice LEFT vs INNER joins.",
          material_markdown: "",
          is_published: true,
          updated_at: "2026-10-10T00:00:00Z",
          topics: [
            {
              id: 20,
              technology: "SQL",
              topic_name: "Joins & Aggregations",
              subtopics_text: "INNER JOIN, LEFT JOIN, GROUP BY",
              comments: "",
              display_order: 1,
              resources: [{ id: 1, title: "SQL Guide", url: "https://example.org/sql-joins" }],
            },
          ],
          schedules: [],
        } as never;
      }
      if (path === "/learning-plan/recipients") {
        return {
          saved_recipients: savedList,
          eligible_interns: [
            {
              id: 1,
              name: "Aarav Sharma",
              email: "aarav@example.com",
              batch_id: 1,
              batch_name: "2026 Batch",
            },
          ],
        } as never;
      }
      return [] as never;
    });

    const postSpy = vi.spyOn(apiModule.api, "post").mockImplementation(async (path: string, body?: unknown) => {
      if (path === "/learning-plan/emails/preview") {
        return {
          subject: "Week 2: SQL Filtering & Joins",
          body: "Hi [Intern Name],\n\nWelcome to Week 2: SQL Filtering & Joins.\n\nThis week's topics:\nSQL:\n  • Joins & Aggregations\n    Sub-topics: INNER JOIN, LEFT JOIN, GROUP BY\n\nBest regards,\nInternTrack Team",
          default_subject: "Week 2: SQL Filtering & Joins",
          default_body:
            "Hi [Intern Name],\n\nWelcome to Week 2: SQL Filtering & Joins.\n\nThis week's topics:\nSQL:\n  • Joins & Aggregations\n    Sub-topics: INNER JOIN, LEFT JOIN, GROUP BY\n\nBest regards,\nInternTrack Team",
          recipient_emails: ["aarav@example.com"],
          attachments: ["Learning_Material.xlsx"],
          default_scheduled_for: "2026-10-12T03:30:00Z",
        } as never;
      }
      if (path === "/learning-plan/recipients") {
        const b = body as { name: string; email: string; recipient_type: string };
        savedList = [
          ...savedList,
          {
            id: 22,
            name: b.name,
            email: b.email,
            recipient_type: b.recipient_type,
            is_active: true,
            created_at: "2026-10-10T00:00:00Z",
          },
        ];
        return savedList[savedList.length - 1] as never;
      }
      if (path === "/learning-plan/emails/schedules") {
        return {
          id: 99,
          schedule_type: "weekly",
          week_id: 2,
          batch_id: 1,
          technology: null,
          subject: "Week 2: Updated SQL Plan",
          body: "Updated body",
          attachments: ["Learning_Material.xlsx"],
          recipient_emails: ["aarav@example.com", "reviewer@example.com"],
          scheduled_for: "2026-10-12T03:30:00Z",
          status: "scheduled",
          retry_count: 0,
          last_error: "",
          sent_at: null,
          created_at: "2026-10-10T00:00:00Z",
          delivery_logs: [],
        } as never;
      }
      return {} as never;
    });

    const patchSpy = vi.spyOn(apiModule.api, "patch").mockResolvedValue({} as never);

    render(
      <MemoryRouter initialEntries={["/learning/weeks/2?batch_id=1"]}>
        <ConfirmProvider>
          <Routes>
            <Route path="/learning/weeks/:weekNumber" element={<WeekEmailConfigurePage />} />
          </Routes>
        </ConfirmProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: "Week 2: SQL Filtering & Joins" })).toBeInTheDocument();
    // Single compose space without inline preview covering the editor
    expect(screen.getByLabelText("Email subject")).toBeInTheDocument();
    expect(screen.getByLabelText("Email body")).toBeInTheDocument();
    expect(screen.queryByText("Hi Aarav Sharma,")).not.toBeInTheDocument();

    // Clicking Preview Email opens popup preview on demand
    fireEvent.click(screen.getByRole("button", { name: /Preview Email/i }));
    expect(await screen.findByRole("heading", { name: "Email Preview" })).toBeInTheDocument();
    expect(screen.getByText("Hi Aarav Sharma,")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close modal" }));

    // Edit Recipients expands inline within the To row
    fireEvent.click(screen.getByRole("button", { name: /Edit Recipients/i }));
    fireEvent.change(screen.getByLabelText("New recipient name"), { target: { value: "QA Reviewer" } });
    fireEvent.change(screen.getByLabelText("New recipient email"), {
      target: { value: "reviewer@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/i }));
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/learning-plan/recipients",
        expect.objectContaining({ email: "reviewer@example.com" })
      );
    });

    // Edit an existing saved recipient inline
    fireEvent.click(screen.getByRole("button", { name: "Edit mentor.lead@example.com" }));
    fireEvent.change(screen.getByLabelText("Edit recipient name"), {
      target: { value: "Lead Updated" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    await waitFor(() => {
      expect(patchSpy).toHaveBeenCalledWith(
        "/learning-plan/recipients/11",
        expect.objectContaining({ name: "Lead Updated" })
      );
    });

    // Edit email subject & schedule on the same compose canvas
    fireEvent.change(screen.getByLabelText("Email subject"), {
      target: { value: "Week 2: Updated SQL Plan" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save & Schedule/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Schedule email" }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/learning-plan/emails/schedules",
        expect.objectContaining({
          week_number: 2,
          subject: "Week 2: Updated SQL Plan",
          send_immediately: false,
        })
      );
    });
  });
});
