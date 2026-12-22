import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmProvider } from "../components/ConfirmDialog";
import { InternScoringPanel } from "../components/InternScoringPanel";
import { Avatar } from "../components/ui";
import { AttendancePage } from "../features/attendance/AttendancePage";
import { DashboardPage } from "../features/dashboard/DashboardPage";
import { InternDetailModal } from "../features/interns/InternDetailModal";
import { MentorAllocationModal } from "../features/interns/MentorAllocationModal";
import { UseCasesSection } from "../features/learning/UseCasesSection";
import { ScoringPage } from "../features/scoring/ScoringPage";
import { UsersPage } from "../features/users/UsersPage";
import * as apiModule from "../lib/api";

let mockRole: "head" | "manager" | "mentor" = "manager";

vi.mock("../lib/auth", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Test User", email: "test@example.com", role: mockRole, is_active: true },
    loading: false,
    authConfig: null,
    loginWithGoogleToken: vi.fn(),
    loginDev: vi.fn(),
    logout: vi.fn(),
  }),
  isHeadOrManager: (r: string | null | undefined) => r === "head" || r === "manager",
}));

vi.mock("../lib/batch", () => ({
  useBatch: () => ({
    batches: [
      { id: 1, name: "2026 Batch", programme_year: 2026, start_date: "2026-10-05", end_date: "2027-04-05", is_active: true, is_current: true, created_at: "2026-10-01T00:00:00Z" },
    ],
    selectedBatchId: 1,
    selectedBatch: { id: 1, name: "2026 Batch", programme_year: 2026, start_date: "2026-10-05", end_date: "2027-04-05", is_active: true, is_current: true, created_at: "2026-10-01T00:00:00Z" },
    setSelectedBatchId: vi.fn(),
    refreshBatches: vi.fn(),
    loading: false,
  }),
}));

describe("InternTrack v2 screens", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockRole = "manager";
  });

  it("Dashboard shows Top 3 scores to Manager and strictly hides them from Mentor", async () => {
    const dashPayload = {
      batch_id: 1,
      batch_name: "2026 Batch",
      total_interns: 7,
      total_mentors: 3,
      selected_interns: 1,
      active_interns: 5,
      completed_interns: 1,
      resigned_interns: 0,
      terminated_interns: 0,
      program_progress: {
        current_week_number: 9,
        total_weeks: 26,
        this_week_range: "30 Nov–04 Dec",
        this_week_topics: ["Joins & Aggregations"],
        completed_weeks: [],
        next_email_date: "07 Dec 2026, 09:30 AM IST",
        today_on_leave: 1,
        today_wfh: 2,
        weeks_schedule: [],
      },
      top_performers: [
        { rank: 1, intern_id: 10, intern_code: "INT-001", intern_name: "Aarav Sharma", overall_average: 4.8, subtopic_average: 4.8 },
      ],
      mentors_summary: [{ mentor_id: 2, mentor_name: "Rohan Verma", current_interns_count: 3, scores_pending: 1 }],
      top_leave_takers: [{ intern_id: 10, intern_code: "INT-001", intern_name: "Aarav Sharma", days: 2 }],
      top_wfh_takers: [],
      unread_notifications_count: 0,
      generated_at: "2026-12-01T10:00:00Z",
    };

    vi.spyOn(apiModule.api, "get").mockResolvedValue(dashPayload as never);

    const { rerender } = render(
      <MemoryRouter>
        <ConfirmProvider>
          <DashboardPage />
        </ConfirmProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText("Top Scores")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Top Scores" })).toHaveAttribute(
      "href",
      "/scoring?tab=scorecard"
    );
    expect(screen.getByText("Most leave taken")).toBeInTheDocument();
    expect(screen.getByText("2 days")).toBeInTheDocument();
    expect(screen.queryByText("Week 9 of 26")).not.toBeInTheDocument();
    expect(screen.getByText("Rohan Verma")).toBeInTheDocument();

    // Clicking a Top Scores row uses modal-route /interns/:id?tab=scoring with backgroundLocation
    const topScoreLinks = screen
      .getAllByRole("link", { name: /Aarav Sharma/i })
      .map((el) => el.getAttribute("href"));
    expect(topScoreLinks).toContain("/interns/10?tab=scoring");
    expect(topScoreLinks).toContain("/interns/10?tab=attendance");

    mockRole = "mentor";
    vi.spyOn(apiModule.api, "get").mockResolvedValue({ ...dashPayload, top_performers: [] } as never);
    rerender(
      <MemoryRouter>
        <ConfirmProvider>
          <DashboardPage />
        </ConfirmProvider>
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.queryByText("Top Scores")).not.toBeInTheDocument();
    });
  });

  it("AttendancePage renders per-intern leave/WFH percentages and today cards", async () => {
    vi.spyOn(apiModule.api, "get").mockImplementation(async (path: string) => {
      if (path.startsWith("/attendance/summary")) {
        return {
          batch_id: 1,
          batch_name: "2026 Batch",
          as_of_date: "2026-12-18",
          on_leave_today: { count: 1, items: [{ intern_id: 1, intern_code: "INT-001", intern_name: "Aarav Sharma", leave_type: "sick", half_day: false, days: 1 }] },
          wfh_today: { count: 0, items: [] },
          rows: [
            {
              intern_id: 1,
              intern_code: "INT-001",
              intern_name: "Aarav Sharma",
              batch_id: 1,
              batch_name: "2026 Batch",
              status: "active",
              start_date: "2026-10-05",
              total_days_since_joining: 75,
              working_days_elapsed: 50,
              leave_days: 2,
              wfh_days: 3,
              leave_pct: 4.0,
              wfh_pct: 6.0,
              leave_by_type: { sick: 2 },
              summary_text: "2 Sick · 3 WFH",
            },
          ],
        } as never;
      }
      return [] as never;
    });

    render(
      <MemoryRouter>
        <ConfirmProvider>
          <AttendancePage />
        </ConfirmProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText("Total days")).toBeInTheDocument();
    expect(screen.getByText("Leave taken")).toBeInTheDocument();
    expect(screen.getByText("WFH taken")).toBeInTheDocument();
    expect(screen.getByText("75 days")).toBeInTheDocument();
    expect(screen.getByText("2 days")).toBeInTheDocument();
    expect(screen.getByText("3 days")).toBeInTheDocument();
    expect(screen.queryByText("Working days so far")).not.toBeInTheDocument();
    expect(screen.queryByText("2 of 50 days")).not.toBeInTheDocument();
    expect(screen.queryByText("96%")).not.toBeInTheDocument();
    expect(screen.queryByText("2 Sick · 3 WFH")).not.toBeInTheDocument();
  });

  it("InternScoringPanel prompts ConfirmDialog with intern & subject summary before submitting", async () => {
    mockRole = "mentor";
    const postSpy = vi.spyOn(apiModule.api, "post").mockResolvedValue({ saved: 1 } as never);
    vi.spyOn(apiModule.api, "get").mockResolvedValue({
      intern_id: 10,
      intern_name: "Aarav Sharma",
      overall_average: null,
      subtopic_average: null,
      rated_subjects_count: 0,
      scored_subtopics_count: 0,
      editable_subjects: ["Excel", "SQL"],
      slot_owners: {
        Excel: "Scored by first mentor",
        SQL: "Scored by first mentor",
        Python: "Scored by second mentor",
        "Data Fundamentals": "Scored by second mentor",
      },
      subject_summaries: [
        { subject: "Excel", subtopic_average: null, scored_subtopics: 0, overall_rating: null, effective_score: null, comment: "" },
        { subject: "SQL", subtopic_average: null, scored_subtopics: 0, overall_rating: null, effective_score: null, comment: "" },
        { subject: "Python", subtopic_average: null, scored_subtopics: 0, overall_rating: null, effective_score: null, comment: "" },
        { subject: "Data Fundamentals", subtopic_average: null, scored_subtopics: 0, overall_rating: null, effective_score: null, comment: "" },
      ],
      topic_averages: [],
      subtopic_scores: [],
    } as never);

    render(
      <ConfirmProvider>
        <InternScoringPanel internId={10} internName="Aarav Sharma" />
      </ConfirmProvider>
    );

    const sqlGroup = await screen.findByRole("group", { name: "SQL rating" });
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Scored by second mentor").length).toBeGreaterThanOrEqual(2);
    fireEvent.click(sqlGroup.querySelectorAll("button")[4]); // score 4 (0..5 scale)
    expect(postSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/Aarav Sharma: SQL = 4/)).toBeInTheDocument();
    expect(postSpy).not.toHaveBeenCalled();

    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save scores" }));
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/scoring/subject-scores",
        expect.objectContaining({ intern_id: 10 })
      );
    });
  });

  it("InternDetailModal removes Status History from Overview and shows duration + leave/WFH columns in Attendance", async () => {
    mockRole = "head";
    vi.spyOn(apiModule.api, "get").mockImplementation(async (path: string) => {
      if (path.startsWith("/people/interns/10")) {
        return {
          intern: {
            id: 10,
            intern_code: "INT-2026-010",
            name: "Aarav Sharma",
            email: "aarav@example.com",
            role_title: "Data & Analytics Intern",
            status: "active",
            batch_id: 1,
            batch_name: "2026 Batch",
            department_allocation: "Data Engineering",
            mentor_id: 2,
            mentor_name: "Rohan Verma",
            second_mentor_id: 3,
            second_mentor_name: "Priya Nair",
            start_date: "2026-07-01",
            end_date: "2026-12-31",
            exit_date: null,
            exit_reason: "",
            notes: "",
            created_at: "2026-07-01T00:00:00Z",
            updated_at: "2026-10-01T00:00:00Z",
          },
          status_history: [
            {
              id: 1,
              from_status: "selected",
              to_status: "active",
              reason: "Joined",
              changed_by_name: "Head",
              changed_at: "2026-07-01T09:00:00Z",
            },
          ],
          mentor_history: [],
          activities: [],
          attendance: {
            total_working_days: 5,
            days_present: 4,
            days_absent: 1,
            half_days: 0,
            attendance_percentage: 80,
            joining_date: "2026-07-01",
            as_of_date: "2026-12-21",
            total_days_since_joining: 174,
            working_days_elapsed: 120,
            non_working_days: 54,
            present_days_in_duration: 118,
            leave_days_taken: 2,
            wfh_days_taken: 3,
            duration_attendance_percentage: 98.3,
            wfh_records: [{ id: 1, intern_id: 10, date: "2026-12-10", notes: "Remote work" }],
            records: [],
          },
          leave_summary: { total_days: 2, record_count: 1, by_category: { sick: 2 } },
          leave_records: [{ id: 5, date: "2026-12-12", category: "sick", days: 2, reason: "Rest" }],
          notes_list: [],
          overall_score_average: 4.1,
          subtopic_score_average: 4.0,
        } as never;
      }
      return [] as never;
    });

    render(
      <MemoryRouter>
        <ConfirmProvider>
          <InternDetailModal internId={10} onClose={vi.fn()} onUpdated={vi.fn()} />
        </ConfirmProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText(/Aarav Sharma \(INT-2026-010\)/)).toBeInTheDocument();
    expect(screen.queryByText("Status History")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Attendance$/i }));
    expect(
      await screen.findByText("Present 118 / 120 working days (98.3%)")
    ).toBeInTheDocument();
    expect(screen.getByText("01/07/26 – 21/12/26")).toBeInTheDocument();
    expect(screen.getAllByText("Leave").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("WFH").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("2 days")).toBeInTheDocument();
    expect(screen.getByText("3 days")).toBeInTheDocument();

    const rows = screen.getAllByRole("row");
    expect(rows.length).toBe(3);
    expect(rows[1]).toHaveTextContent("12/12/26");
    expect(rows[1]).toHaveTextContent("Leave");
    expect(rows[1]).toHaveTextContent("Rest");
    expect(rows[2]).toHaveTextContent("10/12/26");
    expect(rows[2]).toHaveTextContent("WFH");
    expect(rows[2]).toHaveTextContent("Remote work");

    expect(screen.queryByText("Total Days Since Joining")).not.toBeInTheDocument();
    expect(screen.queryByText("Weekends & Holidays")).not.toBeInTheDocument();
    expect(screen.queryByText("Share of Duration")).not.toBeInTheDocument();
    expect(screen.queryByText("Description")).not.toBeInTheDocument();
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument();
  });

  it("ScoringPage Scorecard supports search, department filter, weightage range, and clear filters", async () => {
    mockRole = "head";
    vi.spyOn(apiModule.api, "get").mockImplementation(async (path: string) => {
      if (path.startsWith("/scoring/interns")) {
        return { items: [] } as never;
      }
      if (path.startsWith("/scoring/scorecard")) {
        return {
          batch_id: 1,
          batch_name: "2026 Batch",
          weights: { Excel: 0.2, SQL: 0.3, Python: 0.3, "Data Fundamentals": 0.2 },
          subject_averages: [],
          rows: [
            {
              rank: 1,
              intern_id: 1,
              intern_code: "INT-001",
              intern_name: "Aarav Sharma",
              batch_name: "2026 Batch",
              status: "active",
              excel: 3.5,
              sql: 4.5,
              python: 4.2,
              data_fundamentals: 4.0,
              overall_average: 4.05,
              weighted_total: 4.15,
              role_fit: { suggested_role: "Data Engineering", scores: {}, explanation: "" },
            },
            {
              rank: 2,
              intern_id: 2,
              intern_code: "INT-002",
              intern_name: "Diya Nair",
              batch_name: "2026 Batch",
              status: "active",
              excel: 4.6,
              sql: 3.4,
              python: 2.8,
              data_fundamentals: 3.5,
              overall_average: 3.58,
              weighted_total: 3.48,
              role_fit: { suggested_role: "Power BI", scores: {}, explanation: "" },
            },
            {
              rank: 3,
              intern_id: 3,
              intern_code: "INT-003",
              intern_name: "Kavya Reddy",
              batch_name: "2026 Batch",
              status: "active",
              excel: 3.0,
              sql: 3.6,
              python: 4.6,
              data_fundamentals: 4.0,
              overall_average: 3.8,
              weighted_total: 3.86,
              role_fit: { suggested_role: "Data Science", scores: {}, explanation: "" },
            },
          ],
        } as never;
      }
      return [] as never;
    });

    render(
      <MemoryRouter initialEntries={["/scoring?tab=scorecard"]}>
        <ConfirmProvider>
          <ScoringPage />
        </ConfirmProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    expect(screen.getByText("Diya Nair")).toBeInTheDocument();
    expect(screen.getByText("Kavya Reddy")).toBeInTheDocument();

    // Filter by Department: Power BI
    fireEvent.click(screen.getByRole("button", { name: "Power BI" }));
    expect(screen.getByText("Diya Nair")).toBeInTheDocument();
    expect(screen.queryByText("Aarav Sharma")).not.toBeInTheDocument();
    expect(screen.queryByText("Kavya Reddy")).not.toBeInTheDocument();

    // Clear filters -> all back
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("Aarav Sharma")).toBeInTheDocument();
    expect(screen.getByText("Diya Nair")).toBeInTheDocument();
    expect(screen.getByText("Kavya Reddy")).toBeInTheDocument();

    // Combine Search + Weightage Range (>= 4.0)
    fireEvent.change(screen.getByLabelText("Minimum weightage"), { target: { value: "4.0" } });
    expect(screen.getByText("Aarav Sharma")).toBeInTheDocument();
    expect(screen.queryByText("Diya Nair")).not.toBeInTheDocument();
    expect(screen.queryByText("Kavya Reddy")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search scorecard interns"), { target: { value: "NonExistent" } });
    expect(screen.getByText(/No scorecard records match/i)).toBeInTheDocument();

    // Scorecard Weights has section-wise Edit / Cancel / Save staying on Scorecard
    expect(screen.queryByRole("button", { name: "Save weights" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Edit$/i }));
    expect(screen.getByRole("button", { name: "Save weights" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Save weights" })).not.toBeInTheDocument();
    expect(screen.getByText("Weighted Totals & Ranking")).toBeInTheDocument();
  });

  it("InternDetailModal uses section-wise Edit buttons and stays on active section on Save or Cancel", async () => {
    mockRole = "head";
    vi.spyOn(apiModule.api, "get").mockImplementation(async (path: string) => {
      if (path.startsWith("/people/mentors")) {
        return [
          { id: 2, name: "Rohan Verma" },
          { id: 3, name: "Priya Nair" },
        ] as never;
      }
      if (path.startsWith("/people/interns/10")) {
        return {
          intern: {
            id: 10,
            intern_code: "INT-2026-010",
            name: "Aarav Sharma",
            email: "aarav@example.com",
            internship_title: "Data & Analytics Intern",
            status: "active",
            batch_id: 1,
            batch_name: "2026 Batch",
            department_allocation: "Data Engineering",
            mentor_id: 2,
            mentor_name: "Rohan Verma",
            second_mentor_id: 3,
            second_mentor_name: "Priya Nair",
            start_date: "2026-07-01",
            end_date: "2026-12-31",
            exit_date: null,
            exit_note: "",
            notes: "Strong SQL foundation",
            is_active: true,
            created_at: "2026-07-01T00:00:00Z",
          },
          status_history: [],
          mentor_history: [
            {
              batch_id: 1,
              cohort_batch_name: "2026 Batch",
              phase: 1,
              mentor_id: 2,
              mentor_name: "Rohan Verma",
              mentor_role: "primary",
              source: "shuffled",
              period_start: "2026-07-01",
              period_end: "2026-12-31",
              confirmed_by_name: "Head",
              confirmed_at: "2026-07-01T09:00:00Z",
            },
          ],
          activities: [],
          attendance: {
            total_working_days: 5,
            days_present: 5,
            days_absent: 0,
            half_days: 0,
            attendance_percentage: 100,
            joining_date: "2026-07-01",
            as_of_date: "2026-12-21",
            total_days_since_joining: 174,
            working_days_elapsed: 120,
            non_working_days: 54,
            present_days_in_duration: 120,
            leave_days_taken: 0,
            wfh_days_taken: 0,
            duration_attendance_percentage: 100,
            wfh_records: [],
            records: [],
          },
          leave_summary: { total_days: 0, record_count: 0, by_category: {} },
          leave_records: [],
          notes_list: [],
          overall_score_average: null,
          subtopic_score_average: null,
        } as never;
      }
      return [] as never;
    });

    render(
      <MemoryRouter>
        <ConfirmProvider>
          <InternDetailModal internId={10} onClose={vi.fn()} onUpdated={vi.fn()} />
        </ConfirmProvider>
      </MemoryRouter>
    );

    // Overview has its own Edit button; no common Edit button in footer
    const editOverviewBtn = await screen.findByRole("button", { name: "Edit Overview" });
    expect(screen.getByText("Strong SQL foundation")).toBeInTheDocument();
    fireEvent.click(editOverviewBtn);
    expect(screen.getByText("Edit Overview")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Edit Overview" })).toBeInTheDocument();

    // Mentors History has its own Edit button and stays on Mentors History after Cancel
    fireEvent.click(screen.getByRole("button", { name: /Mentors History/i }));
    const editMentorsBtn = await screen.findByRole("button", { name: "Edit Mentors" });
    fireEvent.click(editMentorsBtn);
    expect(screen.getByText(/First Mentor \(Excel & SQL\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Edit Mentors" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit Overview" })).not.toBeInTheDocument();

    // Attendance tab is read-only: zero Edit buttons
    fireEvent.click(screen.getByRole("button", { name: /^Attendance$/i }));
    expect(await screen.findByText("Present 120 / 120 working days (100%)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit/i })).not.toBeInTheDocument();
  });

  it("InternDetailModal allows changing mentor inside Mentors History and keeps active tab", async () => {
    mockRole = "head";
    const patchSpy = vi.spyOn(apiModule.api, "patch").mockResolvedValue({} as never);
    let currentMentorId = 2;
    let currentMentorName = "Rohan Verma";

    vi.spyOn(apiModule.api, "get").mockImplementation(async (path: string) => {
      if (path.startsWith("/people/mentors")) {
        return [
          { id: 2, name: "Rohan Verma" },
          { id: 3, name: "Priya Nair" },
          { id: 4, name: "Kiran Das" },
        ] as never;
      }
      if (path.startsWith("/people/interns/10")) {
        return {
          intern: {
            id: 10,
            intern_code: "INT-2026-010",
            name: "Aarav Sharma",
            email: "aarav@example.com",
            internship_title: "Data & Analytics Intern",
            status: "active",
            batch_id: 1,
            batch_name: "2026 Batch",
            department_allocation: "Data Engineering",
            mentor_id: currentMentorId,
            mentor_name: currentMentorName,
            second_mentor_id: 3,
            second_mentor_name: "Priya Nair",
            start_date: "2026-07-01",
            end_date: "2026-12-31",
            exit_date: null,
            exit_note: "",
            notes: "",
            is_active: true,
            created_at: "2026-07-01T00:00:00Z",
          },
          status_history: [],
          mentor_history: [
            {
              batch_id: 2,
              cohort_batch_name: "2026 Batch",
              phase: 1,
              mentor_id: currentMentorId,
              mentor_name: currentMentorName,
              mentor_role: "primary",
              source: currentMentorId === 4 ? "edited" : "shuffled",
              period_start: currentMentorId === 4 ? "2026-12-22" : "2026-07-01",
              period_end: "2026-12-31",
              confirmed_by_name: "Head",
              confirmed_at: "2026-12-22T09:00:00Z",
            },
            ...(currentMentorId === 4
              ? [
                  {
                    batch_id: 1,
                    cohort_batch_name: "2026 Batch",
                    phase: 1,
                    mentor_id: 2,
                    mentor_name: "Rohan Verma",
                    mentor_role: "primary",
                    source: "shuffled",
                    period_start: "2026-07-01",
                    period_end: "2026-12-22",
                    confirmed_by_name: "Head",
                    confirmed_at: "2026-07-01T09:00:00Z",
                  },
                ]
              : []),
          ],
          activities: [],
          attendance: {
            total_working_days: 5,
            days_present: 5,
            days_absent: 0,
            half_days: 0,
            attendance_percentage: 100,
            joining_date: "2026-07-01",
            as_of_date: "2026-12-21",
            total_days_since_joining: 174,
            working_days_elapsed: 120,
            non_working_days: 54,
            present_days_in_duration: 120,
            leave_days_taken: 0,
            wfh_days_taken: 0,
            duration_attendance_percentage: 100,
            wfh_records: [],
            records: [],
          },
          leave_summary: { total_days: 0, record_count: 0, by_category: {} },
          leave_records: [],
          notes_list: [],
          overall_score_average: null,
          subtopic_score_average: null,
        } as never;
      }
      return [] as never;
    });

    const onUpdatedSpy = vi.fn();
    render(
      <MemoryRouter>
        <ConfirmProvider>
          <InternDetailModal
            internId={10}
            initialTab="mentors"
            onClose={vi.fn()}
            onUpdated={onUpdatedSpy}
          />
        </ConfirmProvider>
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole("button", { name: "Edit Mentors" }));
    const firstSelect = screen.getByRole("combobox", { name: "Select First Mentor" });
    fireEvent.click(firstSelect);
    fireEvent.mouseDown(await screen.findByRole("option", { name: "Kiran Das" }));

    currentMentorId = 4;
    currentMentorName = "Kiran Das";
    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    const dlg = await screen.findByRole("alertdialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Save mentors" }));

    await waitFor(() => {
      expect(patchSpy).toHaveBeenCalledWith(
        "/people/interns/10/mentors",
        expect.objectContaining({ slot: "primary", mentor_id: 4 })
      );
      expect(onUpdatedSpy).toHaveBeenCalled();
    });
    expect(await screen.findByText(/Current mentor: Kiran Das/)).toBeInTheDocument();
    expect(screen.getByText("01/07/26 → 22/12/26")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Mentors" })).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("Current")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getAllByText(/^Current/)).toHaveLength(1);
  });

  it("MentorAllocationModal hides previous mentor columns in Phase 1 and shows warning popup when Phase 2 is infeasible", async () => {
    mockRole = "head";
    vi.spyOn(apiModule.api, "get").mockResolvedValue([
      { id: 2, name: "Rohan Verma", email: "rohan@example.com", role: "mentor", is_active: true },
      { id: 3, name: "Priya Nair", email: "priya@example.com", role: "mentor", is_active: true },
    ] as never);

    vi.spyOn(apiModule.api, "post").mockImplementation(async (_path: string, body: unknown) => {
      const payload = body as { phase: number };
      if (payload.phase === 1) {
        return {
          phase: 1,
          cohort_batch_id: 1,
          period_start: "2026-10-05",
          period_end: "2027-04-05",
          shuffle_seed: 101,
          assignments: [
            {
              intern_id: 10,
              intern_name: "Aarav Sharma",
              intern_code: "INT-001",
              mentor_id: 2,
              mentor_name: "Rohan Verma",
              previous_mentor_id: null,
              previous_mentor_name: null,
              no_repeated_mentor: true,
              source: "shuffled",
              prior_mentor_ids: [],
            },
          ],
          mentor_loads: [],
          warnings: [],
        } as never;
      }
      throw new apiModule.ApiError(
        400,
        "No eligible mentor left for Aarav Sharma: every active mentor in this batch has already mentored them.",
        { code: "rotation_infeasible" }
      );
    });

    render(
      <MemoryRouter>
        <ConfirmProvider>
          <MentorAllocationModal open onClose={vi.fn()} />
        </ConfirmProvider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: /^Shuffle$/i }));
    expect(await screen.findByText(/Aarav Sharma/)).toBeInTheDocument();
    expect(screen.queryByText("Previous Mentor")).not.toBeInTheDocument();
    expect(screen.queryByText("Check")).not.toBeInTheDocument();
    expect(screen.queryByText("No repeat")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Phase 2$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Shuffle$/i }));
    expect(await screen.findByText("Cannot complete Phase 2 shuffle")).toBeInTheDocument();
    expect(screen.getAllByText(/No eligible mentor left for Aarav Sharma/i).length).toBeGreaterThanOrEqual(1);
    const dlg = screen.getByRole("alertdialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "OK" }));
  });

  it("UseCasesSection shows only the checkbox in Include column without On/Off labels", async () => {
    vi.spyOn(apiModule.api, "get").mockImplementation(async (path: string) => {
      if (path.startsWith("/learning-plan/use-cases")) {
        return {
          eligible_interns_count: 5,
          use_cases: [
            {
              id: 1,
              batch_id: 1,
              technology: "Excel",
              code: "EX-01",
              seq: 1,
              title: "Sales Pivot Dashboard",
              problem_statement: "",
              requirements: "Pivot tables",
              template_markdown: "",
              is_active: true,
              created_at: "2026-10-05T00:00:00Z",
            },
          ],
          assignments: [],
        } as never;
      }
      return [] as never;
    });

    render(
      <MemoryRouter>
        <ConfirmProvider>
          <UseCasesSection
            batches={[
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
            ]}
            initialBatchId="1"
            onError={vi.fn()}
            onNotice={vi.fn()}
          />
        </ConfirmProvider>
      </MemoryRouter>
    );

    const checkbox = await screen.findByRole("checkbox", { name: "Include Sales Pivot Dashboard" });
    expect(checkbox).toBeChecked();
    expect(screen.queryByText(/^On$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Off$/)).not.toBeInTheDocument();
  });

  it("Avatar renders two initials from name or first two letters of email when name is absent", () => {
    const { rerender } = render(<Avatar name="Priya Menon" email="mentor@example.com" />);
    expect(screen.getByText("PM")).toBeInTheDocument();

    rerender(<Avatar name="Priya" email="priya@example.com" />);
    expect(screen.getByText("PR")).toBeInTheDocument();

    rerender(<Avatar name="" email="ankita.verma@example.com" />);
    expect(screen.getByText("AN")).toBeInTheDocument();
  });

  it("UsersPage removes the Batch column and does not show batch year under roles", async () => {
    mockRole = "head";
    vi.spyOn(apiModule.api, "get").mockImplementation(async (path: string) => {
      if (path.startsWith("/people/users")) {
        return [
          {
            id: 1,
            email: "mentor@example.com",
            name: "Rohan Verma",
            role: "mentor",
            is_active: true,
            batch_ids: [1],
            created_at: "2026-10-01T00:00:00Z",
          },
        ] as never;
      }
      if (path.startsWith("/people/interns")) {
        return [
          {
            id: 10,
            intern_code: "INT-001",
            name: "Aarav Sharma",
            email: "aarav@example.com",
            internship_title: "Data & Analytics Intern",
            status: "active",
            batch_id: 1,
            batch_name: "2026 Batch",
            department_allocation: null,
            mentor_id: 1,
            mentor_name: "Rohan Verma",
            second_mentor_id: null,
            second_mentor_name: null,
            start_date: "2026-10-05",
            end_date: "2027-04-05",
            notes: "",
            is_active: true,
            created_at: "2026-10-05T00:00:00Z",
          },
        ] as never;
      }
      return [] as never;
    });

    render(
      <MemoryRouter>
        <ConfirmProvider>
          <UsersPage />
        </ConfirmProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    expect(screen.getByText("Rohan Verma")).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: /Batch/i })).not.toBeInTheDocument();
    expect(screen.queryByText("2026")).not.toBeInTheDocument();
    expect(screen.queryByText("2026 Batch")).not.toBeInTheDocument();
  });
});
