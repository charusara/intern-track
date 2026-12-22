import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog, ConfirmProvider, useMessages } from "./ConfirmDialog";

describe("ConfirmDialog (Change 6)", () => {
  it("keeps destructive confirm button disabled until mandatory note is provided and focuses Cancel by default", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmDialog
        open
        title="Deactivate Aarav Sharma?"
        description="Removes portal access immediately."
        confirmLabel="Deactivate user"
        destructive
        requireNote
        noteLabel="Reason for deactivation"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );

    const confirmBtn = screen.getByRole("button", { name: "Deactivate user" });
    expect(confirmBtn).toBeDisabled();

    // Destructive actions focus Cancel by default
    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    expect(document.activeElement).toBe(cancelBtn);

    // Attempting click while disabled does not submit
    fireEvent.click(confirmBtn);
    expect(onConfirm).not.toHaveBeenCalled();

    // Whitespace-only note keeps button disabled
    const noteInput = screen.getByLabelText(/Reason for deactivation/);
    fireEvent.change(noteInput, { target: { value: "   " } });
    expect(confirmBtn).toBeDisabled();

    // Valid note enables confirm button and passes trimmed note
    fireEvent.change(noteInput, { target: { value: "Internship completed" } });
    expect(confirmBtn).toBeEnabled();
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ note: "Internship completed" })
    );
  });

  it("closes on Escape and Cancel click", () => {
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Approve shuffle?"
        description="Saves mentor pairings."
        confirmLabel="Approve allocation"
        onCancel={onCancel}
        onConfirm={vi.fn()}
      />
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("useMessages renders auto-closing success toast and user-dismissed error popup with next step & email status", async () => {
    vi.useFakeTimers();
    function Harness() {
      const messages = useMessages();
      return (
        <div>
          <button type="button" onClick={() => messages.success("Saved successfully.")}>
            Trigger Success
          </button>
          <button
            type="button"
            onClick={() =>
              messages.error({
                title: "Email failed",
                reason: "[Errno 11001] getaddrinfo failed",
                nextStep: "Verify recipient email and Gmail settings, then retry.",
                emailResults: [
                  { recipient: "ok@company.com", status: "sent", reason: null },
                  { recipient: "bad@example.invalid", status: "failed", reason: "DNS lookup failed" },
                ],
              })
            }
          >
            Trigger Error
          </button>
        </div>
      );
    }

    render(
      <ConfirmProvider>
        <Harness />
      </ConfirmProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Trigger Success" }));
    expect(screen.getByText("Saved successfully.")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(3600);
    });
    expect(screen.queryByText("Saved successfully.")).not.toBeInTheDocument();
    vi.useRealTimers();

    fireEvent.click(screen.getByRole("button", { name: "Trigger Error" }));
    expect(await screen.findByText("Email failed")).toBeInTheDocument();
    expect(screen.getByText("[Errno 11001] getaddrinfo failed")).toBeInTheDocument();
    expect(screen.getByText(/Verify recipient email and Gmail settings/)).toBeInTheDocument();
    expect(screen.getByText("ok@company.com")).toBeInTheDocument();
    expect(screen.getByText("bad@example.invalid")).toBeInTheDocument();
    expect(screen.getByText("DNS lookup failed")).toBeInTheDocument();
    expect(screen.getByText("Sent")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => {
      expect(screen.queryByText("Email failed")).not.toBeInTheDocument();
    });
  });
});
