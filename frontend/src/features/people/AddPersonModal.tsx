import { useEffect, useState } from "react";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import { Select } from "../../components/Select";
import { api, formatErrorMessage, getFieldErrors } from "../../lib/api";
import { useBatch } from "../../lib/batch";
import type { InternStatus, PersonCreateRole } from "../../lib/types";

const PERSON_ROLES: { value: PersonCreateRole; label: string }[] = [
  { value: "intern", label: "Intern (Record Only — No Login)" },
  { value: "mentor", label: "Mentor (Staff Login)" },
  { value: "manager", label: "Manager (Staff Login)" },
  { value: "head", label: "Intern Head (Staff Login)" },
];

const INITIAL_INTERN_STATUSES: { value: InternStatus; label: string }[] = [
  { value: "selected", label: "Upcoming" },
  { value: "active", label: "Active" },
];

export function AddPersonModal({
  open,
  defaultRole = "intern",
  onClose,
  onCreated,
}: {
  open: boolean;
  defaultRole?: PersonCreateRole;
  onClose: () => void;
  onCreated: () => Promise<void> | void;
}) {
  const { batches, selectedBatchId } = useBatch();

  const [role, setRole] = useState<PersonCreateRole>(defaultRole);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [batchId, setBatchId] = useState("");
  const [mentorBatchIds, setMentorBatchIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [status, setStatus] = useState<InternStatus>("selected");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRole(defaultRole);
    setName("");
    setEmail("");
    setStatus("selected");
    setError(null);
    setFieldErrors({});
    setNotice(null);

    const defId =
      selectedBatchId !== null
        ? String(selectedBatchId)
        : batches[0]
        ? String(batches[0].id)
        : "";
    setBatchId(defId);
    setMentorBatchIds(defId ? [defId] : []);

    const b = batches.find((item) => String(item.id) === defId);
    setStartDate(b?.start_date || new Date().toISOString().slice(0, 10));
    setEndDate(b?.end_date || "");
  }, [open, defaultRole, selectedBatchId, batches]);

  async function submitPerson(keepOpen: boolean) {
    setError(null);
    setFieldErrors({});
    setNotice(null);
    const localErrors: Record<string, string> = {};
    if (!name.trim()) localErrors.name = "Full name is required.";
    if (!email.trim()) localErrors.email = "Email is required.";
    if (role === "intern" && endDate && startDate && endDate < startDate) {
      localErrors.end_date = "End date cannot be earlier than start date.";
    }
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setError(Object.values(localErrors)[0]);
      return;
    }
    setSaving(true);
    try {
      await api.post("/people/persons", {
        role,
        name: name.trim(),
        email: email.trim(),
        batch_id: role === "intern" && batchId ? Number(batchId) : undefined,
        batch_ids: role === "mentor" ? mentorBatchIds.map(Number) : [],
        start_date: role === "intern" ? startDate : undefined,
        end_date: role === "intern" && endDate ? endDate : undefined,
        status: role === "intern" ? status : "selected",
      });
      await onCreated();
      if (keepOpen) {
        setNotice(`Added ${name.trim()} (${role}). Ready for the next person.`);
        setName("");
        setEmail("");
      } else {
        onClose();
      }
    } catch (err) {
      setFieldErrors(getFieldErrors(err));
      setError(formatErrorMessage(err, "Failed to save person."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Person"
      subtitle="Add an intern, mentor, manager, or intern head"
      footer={
        <>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-xs"
            disabled={saving}
            onClick={() => submitPerson(true)}
          >
            Save and add another
          </button>
          <button
            type="submit"
            form="add-person-form"
            className="btn-primary-gradient px-4 py-1.5 text-xs"
            disabled={saving}
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </>
      }
    >
      <form
        id="add-person-form"
        onSubmit={(e) => {
          e.preventDefault();
          submitPerson(false);
        }}
        className="space-y-3"
      >
        {error && (
          <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger-ink">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-lg border border-primary-border bg-primary-soft px-3 py-2 text-xs text-primary-pressed">
            {notice}
          </div>
        )}

        <FormField label="Role" required>
          <Select
            ariaLabel="Person role"
            value={role}
            onChange={(v) => setRole(v as PersonCreateRole)}
            options={PERSON_ROLES}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Full Name" required error={fieldErrors.name}>
            <input
              className="field-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aarav Sharma"
              required
            />
          </FormField>
          <FormField label="Email" required error={fieldErrors.email}>
            <input
              type="email"
              className="field-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              required
            />
          </FormField>
        </div>

        {role === "intern" && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Batch" required>
                <Select
                  ariaLabel="Intern batch"
                  value={batchId}
                  onChange={(v) => {
                    setBatchId(v);
                    const b = batches.find((item) => String(item.id) === v);
                    if (b) {
                      setStartDate(b.start_date);
                      if (b.end_date) setEndDate(b.end_date);
                    }
                  }}
                  options={batches.map((b) => ({ value: String(b.id), label: b.name }))}
                />
              </FormField>
              <FormField label="Initial Status" required>
                <Select
                  ariaLabel="Initial status"
                  value={status}
                  onChange={(v) => setStatus(v as InternStatus)}
                  options={INITIAL_INTERN_STATUSES}
                />
              </FormField>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Start Date" required>
                <input
                  type="date"
                  className="field-input"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                />
              </FormField>
              <FormField label="End Date" required>
                <input
                  type="date"
                  className="field-input"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                />
              </FormField>
            </div>
          </>
        )}

        {role === "mentor" && (
          <FormField label="Assigned Batches">
            <Select
              multiple
              ariaLabel="Mentor batches"
              values={mentorBatchIds}
              onChangeMultiple={setMentorBatchIds}
              placeholder="Select batches for this mentor..."
              options={batches.map((b) => ({ value: String(b.id), label: b.name }))}
            />
          </FormField>
        )}
      </form>
    </Modal>
  );
}
