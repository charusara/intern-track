import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "./ConfirmDialog";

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
});
