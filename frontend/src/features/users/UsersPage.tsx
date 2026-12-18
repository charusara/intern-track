import { FileSpreadsheet, Plus, UserCheck, UserX } from "lucide-react";
import { useEffect, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { DataTable } from "../../components/DataTable";
import { StatusBadge, formatRoleLabel } from "../../components/StatusBadge";
import { TealSelect } from "../../components/TealSelect";
import { ApiError, api } from "../../lib/api";
import { useBatch } from "../../lib/batch";
import type { User, UserRole } from "../../lib/types";
import { AddPersonModal } from "../people/AddPersonModal";
import { PastePeopleModal } from "../people/PastePeopleModal";

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "head", label: "Intern Head" },
  { value: "manager", label: "Manager" },
  { value: "mentor", label: "Mentor" },
  { value: "intern", label: "Intern" },
];

export function UsersPage() {
  const { batches } = useBatch();
  const confirm = useConfirm();

  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);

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
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">Users</h1>
          <p className="text-xs text-ink-muted">
            Allow-listed staff accounts, role permissions, and mentor batch links
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-xs"
            onClick={() => setPasteOpen(true)}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Paste from Excel
          </button>
          <button
            type="button"
            className="btn-primary-gradient px-3.5 py-1.5 text-xs"
            onClick={() => setAddOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Person
          </button>
        </div>
      </div>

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
              render: (u) => <strong className="text-ink">{u.name}</strong>,
            },
            {
              key: "email",
              header: "Email",
              sortValue: (u) => u.email,
              render: (u) => <span className="text-ink-muted">{u.email}</span>,
            },
            {
              key: "role",
              header: "Role",
              sortValue: (u) => u.role,
              filterOptions: ROLE_OPTIONS,
              filterMatch: (u, val) => u.role === val,
              render: (u) => (
                <div className="space-y-0.5">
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
                  {u.role === "mentor" && (u.batch_ids?.length ?? 0) > 0 && (
                    <div className="text-[11px] text-ink-muted">
                      {u.batch_ids?.map((id) => batchNameById[id] || `Batch ${id}`).join(", ")}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "status",
              header: "Status",
              sortValue: (u) => (u.is_active ? "active" : "inactive"),
              filterOptions: [
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
              ],
              filterMatch: (u, val) => (u.is_active ? "active" : "inactive") === val,
              render: (u) => (
                <div>
                  <StatusBadge
                    label={u.is_active ? "Active" : "Inactive"}
                    variant={u.is_active ? "active" : "danger"}
                  />
                  {!u.is_active && u.deactivation_note && (
                    <div className="mt-0.5 max-w-[180px] truncate text-[11px] text-ink-muted">
                      {u.deactivation_note}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "actions",
              header: "Actions",
              cellClassName: "whitespace-nowrap",
              render: (u) => (
                <div className="flex items-center gap-2">
                  <div className="w-32">
                    <TealSelect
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
                      u.is_active ? "btn-danger px-2.5 py-1 text-xs" : "btn-soft px-2.5 py-1 text-xs"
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
    </div>
  );
}
