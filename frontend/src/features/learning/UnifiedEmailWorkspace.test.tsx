import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmProvider } from "../../components/ConfirmDialog";
import * as apiModule from "../../lib/api";
import { LearningCommunicationsPage } from "./LearningCommunicationsPage";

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

describe("Unified Email Management Workspace", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("edits Excel cells, adds rows/columns, updates live preview placeholders, manages recipients, and sends in one screen", async () => {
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
      if (path.startsWith("/learning-plan/weeks")) {
        return [
          {
            id: 1,
            week_number: 1,
            title: "Pre-Induction Fundamentals",
            week_start_date: "2026-10-05",
            technologies: "Excel",
            topics_count: 2,
            is_published: true,
            scheduled_email_at: "2026-10-05T04:00:00Z",
            email_status: "not_scheduled",
            schedule_id: null,
          },
        ] as never;
      }
      if (path === "/learning-plan/workbook/grid") {
        return {
          id: 1,
          filename: "Cohort_List.xlsx",
          file_size: 4096,
          updated_at: "2026-12-21T10:00:00Z",
          parsed_from_file: true,
          external_source_status: { configured: true, available: true, status_message: "ok" },
          sheets: [
            {
              name: "Contacts",
              columns: ["Name", "Email", "Track"],
              rows: [
                { Name: "Aarav Sharma", Email: "aarav@example.com", Track: "SQL Fundamentals" },
              ],
              email_columns: ["Email"],
              detected_contacts: [
                { name: "Aarav Sharma", email: "aarav@example.com", row_index: 0 },
              ],
              placeholders: ["[Intern Name]", "{{Name}}", "{{Email}}", "{{Track}}"],
            },
          ],
        } as never;
      }
      if (path === "/learning-plan/recipients") {
        return {
          saved_recipients: [],
          eligible_interns: [
            {
              id: 10,
              name: "Aarav Sharma",
              email: "aarav@example.com",
              batch_id: 1,
              batch_name: "2026 Batch",
            },
          ],
        } as never;
      }
      if (path === "/learning-plan/emails/schedules") {
        return [] as never;
      }
      return [] as never;
    });

    const putSpy = vi.spyOn(apiModule.api, "put").mockResolvedValue({
      id: 1,
      filename: "Cohort_List.xlsx",
      file_size: 4200,
      updated_at: "2026-12-21T10:05:00Z",
      parsed_from_file: true,
      sheets: [
        {
          name: "Contacts",
          columns: ["Name", "Email", "Track"],
          rows: [{ Name: "Aarav Sharma", Email: "aarav@example.com", Track: "Advanced Python" }],
          email_columns: ["Email"],
          detected_contacts: [{ name: "Aarav Sharma", email: "aarav@example.com", row_index: 0 }],
          placeholders: ["[Intern Name]", "{{Name}}", "{{Email}}", "{{Track}}"],
        },
      ],
    } as never);

    const postSpy = vi.spyOn(apiModule.api, "post").mockImplementation(async (path: string) => {
      if (path === "/learning-plan/recipients") {
        return {
          id: 99,
          name: "Extra Mentor",
          email: "extra@example.com",
          recipient_type: "custom",
          is_active: true,
          created_at: "2026-12-21T10:00:00Z",
        } as never;
      }
      if (path === "/learning-plan/emails/unified-send") {
        return {
          id: 50,
          schedule_type: "custom",
          week_id: null,
          batch_id: 1,
          technology: null,
          subject: "Track: Advanced Python",
          body: "Hi Aarav Sharma",
          attachments: ["Cohort_List.xlsx"],
          attachment_filename: "Cohort_List.xlsx",
          attachment_size: 4200,
          has_attachment_blob: true,
          recipient_emails: ["aarav@example.com", "extra@example.com"],
          scheduled_for: "2026-12-21T10:05:00Z",
          status: "sent",
          retry_count: 0,
          last_error: "",
          sent_at: "2026-12-21T10:05:00Z",
          created_at: "2026-12-21T10:05:00Z",
          delivery_logs: [
            {
              id: 1,
              schedule_id: 50,
              recipient_email: "aarav@example.com",
              status: "sent",
              provider_message_id: "m1",
              error_detail: "",
              attempted_at: "2026-12-21T10:05:00Z",
            },
          ],
        } as never;
      }
      return {} as never;
    });

    render(
      <MemoryRouter>
        <ConfirmProvider>
          <LearningCommunicationsPage />
        </ConfirmProvider>
      </MemoryRouter>
    );

    // Wait for Excel spreadsheet & Email workspace to load in ONE screen
    const trackCell = await screen.findByLabelText("Row 1 Track");
    expect(screen.getByText("Excel Spreadsheet")).toBeInTheDocument();
    expect(screen.getByText("Recipients")).toBeInTheDocument();
    expect(screen.getByText("Email Editor & Live Preview")).toBeInTheDocument();

    // Edit spreadsheet cell and verify immediate live preview substitution
    fireEvent.change(trackCell, { target: { value: "Advanced Python" } });
    const subjectInput = screen.getByLabelText("Email subject");
    fireEvent.change(subjectInput, { target: { value: "Track: {{Track}}" } });
    expect(await screen.findByText("Track: Advanced Python")).toBeInTheDocument();

    // Add a column & a row inline without modals
    fireEvent.change(screen.getByPlaceholderText("New column..."), { target: { value: "Deadline" } });
    fireEvent.click(screen.getByRole("button", { name: /^Col$/i }));
    expect(await screen.findByRole("button", { name: "Delete column Deadline" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add Row/i }));
    expect(await screen.findByLabelText("Row 2 Track")).toBeInTheDocument();

    // Add an extra recipient inline on the same screen
    fireEvent.change(screen.getByLabelText("New recipient name"), {
      target: { value: "Extra Mentor" },
    });
    fireEvent.change(screen.getByLabelText("New recipient email"), {
      target: { value: "extra@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/i }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/learning-plan/recipients",
        expect.objectContaining({ email: "extra@example.com" })
      );
    });

    // Send email -> saves dirty workbook and dispatches unified-send after confirmation
    fireEvent.click(screen.getByRole("button", { name: /Send Email/i }));
    const confirmBtn = await screen.findByRole("button", { name: "Send Email" });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith(
        "/learning-plan/workbook/grid",
        expect.objectContaining({ filename: "Cohort_List.xlsx" })
      );
      expect(postSpy).toHaveBeenCalledWith(
        "/learning-plan/emails/unified-send",
        expect.objectContaining({
          subject: "Track: {{Track}}",
          send_immediately: true,
        })
      );
    });
  });
});
