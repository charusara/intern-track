import { FileSpreadsheet, Plus, UserCheck, UserX } from "lucide-react";
import { useEffect, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import { StatusBadge, formatRoleLabel } from "../../components/StatusBadge";
import { Select } from "../../components/Select";
import { Button, PageHeader } from "../../components/ui";
import { ApiError, api } from "../../lib/api";
import { useBatch } from "../../lib/batch";
import type { User, UserRole } from "../../lib/types";
import { AddPersonModal } from "../people/AddPersonModal";
import { PastePeopleModal } from "../people/PastePeopleModal";

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "head", label: "Intern Head" },
  { value: "manager", label: "Manager" },
  { value: "mentor", label: "Mentor" },
];

export function UsersPage() {
  const { batches } = useBatch();
  const confirm = useConfirm();

  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<User | null>(null);
  const [assignedToReplace, setAssignedToReplace] = useState<
    { intern_id: number; intern_code: string | null; intern_name: string; slot: "primary" | "secondary"; other_mentor_id: number | null }[]
  >([]);
  const [repMap, setRepMap] = useState<Record<string, string>>({});
  const [deactivateNote, setDeactivateNote] = useState("");
  const [deactivating, setDeactivating] = useState(false);

  async function loadUsers() {
    setLoading(true);
    setError(null);
    try {
      const list = await api.get<User[]>("/people/users?include_inactive=true");
      setUsers(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load users.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  const batchNameById = Object.fromEntries(batches.map((b) => [b.id, b.name]));

  async function handleRoleChange(u: User, newRole: string) {
    if (newRole === u.role) return;
    await confirm({
      title: `Change role for ${u.name}?`,
      description: `Update ${u.name} from ${formatRoleLabel(u.role)} to ${formatRoleLabel(newRole)}.`,
      confirmLabel: "Change role",
      successMessage: `Updated role for ${u.name}.`,
      onConfirm: async () => {
        await api.patch(`/people/users/${u.id}`, { role: newRole });
        await loadUsers();
      },
    });
  }

  async function handleToggleActive(u: User) {
    if (u.is_active) {
      if (u.role === "mentor") {
        try {
          const assigned = await api.get<
            { intern_id: number; intern_code: string | null; intern_name: string; slot: "primary" | "secondary"; other_mentor_id: number | null }[]
          >(`/people/users/${u.id}/assigned-interns`);
          if (assigned.length > 0) {
            setDeactivateTarget(u);
            setAssignedToReplace(assigned);
            setRepMap({});
            setDeactivateNote("");
            return;
          }
        } catch {
          // Fall through to standard confirm if lookup fails
        }
      }
      await confirm({
        title: `Deactivate ${u.name}?`,
        description: `${u.name} will lose portal access immediately until reactivated.`,
        confirmLabel: "Deactivate user",
        destructive: true,
        requireNote: true,
        noteLabel: "Reason for deactivation",
        notePlaceholder: "Required note...",
        successMessage: `${u.name} deactivated.`,
        onConfirm: async ({ note }) => {
          await api.patch(`/people/users/${u.id}`, { is_active: false, note });
          await loadUsers();
        },
      });
    } else {
      await confirm({
        title: `Reactivate ${u.name}?`,
        description: `Restore portal access for ${u.name}.`,
        confirmLabel: "Reactivate user",
        successMessage: `${u.name} reactivated.`,
        onConfirm: async () => {
          await api.patch(`/people/users/${u.id}`, { is_active: true });
          await loadUsers();
        },
      });
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Users"
        subtitle="Allow-listed staff accounts, role permissions, and mentor batch links"
        action={
          <>
            <Button variant="secondary" size="md" onClick={() => setPasteOpen(true)}>
              <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />
              Paste from Excel
            </Button>
            <Button variant="primary" size="md" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              Add Person
            </Button>
          </>
        }
      />

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger-border bg-danger-soft px-4 py-2.5 text-xs text-danger-ink"
        >
          {error}
        </div>
      )}

      <div className="surface-card">
        <DataTable
          rows={users}
          rowKey={(u) => u.id}
          loading={loading}
          searchable
          searchPlaceholder="Search by name or email..."
          getSearchText={(u) => `${u.name} ${u.email} ${u.role}`}
          clientPagination
          pageSize={15}
          urlPrefix="users"
          columns={[
            {
              key: "name",
              header: "Full Name",
              sortValue: (u) => u.name,
              render: (u) => (
                <strong className="block max-w-44 truncate text-ink" title={u.name}>
                  {u.name}
                </strong>
              ),
            },
            {
              key: "email",
              header: "Email",
              sortValue: (u) => u.email,
              render: (u) => (
                <span className="block max-w-56 truncate text-ink-muted" title={u.email}>
                  {u.email}
                </span>
              ),
            },
            {
              key: "role",
              header: "Role",
              align: "left",
              headerClassName: "w-status-col",
              cellClassName: "w-status-col whitespace-nowrap",
              sortValue: (u) => u.role,
              filterOptions: ROLE_OPTIONS,
              filterMatch: (u, val) => u.role === val,
              render: (u) => (
                <StatusBadge
                  label={formatRoleLabel(u.role)}
                  variant={
                    u.role === "head"
                      ? "active"
                      : u.role === "manager"
                      ? "info"
                      : u.role === "mentor"
                      ? "cyan"
                      : "neutral"
                  }
                />
              ),
            },
            {
              key: "batches",
              header: "Batches",
              align: "left",
              headerClassName: "w-40",
              cellClassName: "w-40 whitespace-nowrap",
              sortValue: (u) =>
                u.role === "mentor" && (u.batch_ids?.length ?? 0) > 0
                  ? u.batch_ids?.map((id) => batchNameById[id] || `Batch ${id}`).join(", ") || ""
                  : "",
              render: (u) => {
                if (u.role !== "mentor" || (u.batch_ids?.length ?? 0) === 0) {
                  return <span className="text-xs text-ink-muted">—</span>;
                }
                const batchText = u.batch_ids
                  ?.map((id) => batchNameById[id] || `Batch ${id}`)
                  .join(", ");
                return (
                  <span
                    className="block max-w-36 truncate text-xs text-ink-muted"
                    title={batchText}
                  >
                    {batchText}
                  </span>
                );
              },
            },
            {
              key: "status",
              header: "Status",
              align: "left",
              headerClassName: "w-status-col",
              cellClassName: "w-status-col whitespace-nowrap",
              sortValue: (u) => (u.is_active ? "active" : "inactive"),
              filterOptions: [
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
              ],
              filterMatch: (u, val) => (u.is_active ? "active" : "inactive") === val,
              render: (u) => (
                <span
                  className="inline-flex items-center"
                  title={!u.is_active && u.deactivation_note ? u.deactivation_note : undefined}
                >
                  <StatusBadge
                    label={u.is_active ? "Active" : "Inactive"}
                    variant={u.is_active ? "active" : "danger"}
                  />
                </span>
              ),
            },
            {
              key: "actions",
              header: "Actions",
              align: "right",
              headerClassName: "w-64",
              cellClassName: "w-64 whitespace-nowrap",
              render: (u) => (
                <div className="flex items-center justify-end gap-2">
                  <div className="w-32 text-left">
                    <Select
                      ariaLabel={`Change role for ${u.name}`}
                      compact
                      value={u.role}
                      onChange={(val) => handleRoleChange(u, val)}
                      options={ROLE_OPTIONS}
                    />
                  </div>
                  <button
                    type="button"
                    title={u.is_active ? "Deactivate" : "Reactivate"}
                    className={
                      u.is_active ? "btn-danger !h-control-sm !px-3" : "btn-soft !h-control-sm !px-3"
                    }
                    onClick={() => handleToggleActive(u)}
                  >
                    {u.is_active ? (
                      <>
                        <UserX className="h-3.5 w-3.5" />
                        Deactivate
                      </>
                    ) : (
                      <>
                        <UserCheck className="h-3.5 w-3.5" />
                        Reactivate
                      </>
                    )}
                  </button>
                </div>
              ),
            },
          ]}
        />
      </div>

      <AddPersonModal
        open={addOpen}
        defaultRole="mentor"
        onClose={() => setAddOpen(false)}
        onCreated={loadUsers}
      />
      <PastePeopleModal
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        onImported={loadUsers}
      />

      <Modal
        open={deactivateTarget !== null}
        onClose={() => setDeactivateTarget(null)}
        title={deactivateTarget ? `Replace & Deactivate ${deactivateTarget.name}` : "Replace Mentor"}
        subtitle="Assign an active replacement mentor for every intern before deactivation completes"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary px-3 py-1.5 text-xs"
              onClick={() => setDeactivateTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                deactivating ||
                !deactivateNote.trim() ||
                assignedToReplace.some((a) => !repMap[`${a.intern_id}:${a.slot}`])
              }
              className="inline-flex items-center justify-center rounded-lg bg-danger px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-danger-ink disabled:cursor-not-allowed disabled:opacity-50"
              onClick={async () => {
                if (!deactivateTarget) return;
                setDeactivating(true);
                setError(null);
                try {
                  await api.patch(`/people/users/${deactivateTarget.id}`, {
                    is_active: false,
                    note: deactivateNote.trim(),
                    replacements: assignedToReplace.map((a) => ({
                      intern_id: a.intern_id,
                      slot: a.slot,
                      replacement_mentor_id: Number(repMap[`${a.intern_id}:${a.slot}`]),
                    })),
                  });
                  setDeactivateTarget(null);
                  await loadUsers();
                } catch (err) {
                  setError(err instanceof ApiError ? err.message : "Failed to deactivate mentor.");
                } finally {
                  setDeactivating(false);
                }
              }}
            >
              {deactivating ? "Deactivating..." : "Replace & Deactivate"}
            </button>
          </>
        }
      >
        {deactivateTarget && (
          <div className="space-y-3 text-xs">
            <FormField label="Apply one replacement mentor to all">
              <Select
                ariaLabel="Replace all interns with mentor"
                value=""
                onChange={(val) => {
                  if (!val) return;
                  const next: Record<string, string> = {};
                  for (const a of assignedToReplace) {
                    if (String(a.other_mentor_id) !== val) {
                      next[`${a.intern_id}:${a.slot}`] = val;
                    }
                  }
                  setRepMap(next);
                }}
                options={[
                  { value: "", label: "Choose a mentor for all..." },
                  ...users
                    .filter((m) => m.role === "mentor" && m.is_active && m.id !== deactivateTarget.id)
                    .map((m) => ({ value: String(m.id), label: m.name })),
                ]}
              />
            </FormField>

            <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
              {assignedToReplace.map((a) => {
                const key = `${a.intern_id}:${a.slot}`;
                return (
                  <div key={key} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                    <div>
                      <strong className="text-ink">{a.intern_name}</strong>
                      <div className="text-[11px] text-ink-muted">
                        {a.slot === "primary" ? "First mentor (Excel & SQL)" : "Second mentor (Python & Fundamentals)"}
                      </div>
                    </div>
                    <div className="w-48">
                      <Select
                        ariaLabel={`Replacement mentor for ${a.intern_name}`}
                        compact
                        value={repMap[key] || ""}
                        onChange={(val) => setRepMap((prev) => ({ ...prev, [key]: val }))}
                        options={[
                          { value: "", label: "Select mentor..." },
                          ...users
                            .filter(
                              (m) =>
                                m.role === "mentor" &&
                                m.is_active &&
                                m.id !== deactivateTarget.id &&
                                m.id !== a.other_mentor_id
                            )
                            .map((m) => ({ value: String(m.id), label: m.name })),
                        ]}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <FormField label="Reason for deactivation" required>
              <textarea
                rows={2}
                className="field-input"
                value={deactivateNote}
                placeholder="Required note..."
                onChange={(e) => setDeactivateNote(e.target.value)}
              />
            </FormField>
          </div>
        )}
      </Modal>
    </div>
  );
}
