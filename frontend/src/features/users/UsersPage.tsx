import { ExternalLink, FileSpreadsheet, Plus, UserCheck, UserX } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useConfirm, useMessages } from "../../components/ConfirmDialog";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import {
  type BadgeVariant,
  StatusBadge,
  formatInternStatusLabel,
  formatRoleLabel,
  internStatusVariant,
} from "../../components/StatusBadge";
import { Select } from "../../components/Select";
import { Button, PageHeader } from "../../components/ui";
import { ApiError, api } from "../../lib/api";
import type { Intern, User, UserRole } from "../../lib/types";
import { AddPersonModal } from "../people/AddPersonModal";
import { PastePeopleModal } from "../people/PastePeopleModal";

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "head", label: "Intern Head" },
  { value: "manager", label: "Manager" },
  { value: "mentor", label: "Mentor" },
];

interface DirectoryPersonRow {
  rowKey: string;
  kind: "staff" | "intern";
  id: number;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  statusLabel: string;
  statusFilterValue: "active" | "inactive";
  statusVariant: BadgeVariant;
  deactivationNote?: string | null;
  staffUser?: User;
}

export function UsersPage() {
  const confirm = useConfirm();
  const messages = useMessages();
  const location = useLocation();

  const [peopleRows, setPeopleRows] = useState<DirectoryPersonRow[]>([]);
  const [staffUsers, setStaffUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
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
    setLoadError(null);
    try {
      const [userList, internList] = await Promise.all([
        api.get<User[]>("/people/users?include_inactive=true"),
        api
          .get<Intern[]>("/people/interns?include_inactive=true&include_exited=true")
          .catch(() => [] as Intern[]),
      ]);

      const internByEmail = new Map(
        internList.map((i) => [i.email.trim().toLowerCase(), i])
      );

      const seenEmails = new Set<string>();
      const rows: DirectoryPersonRow[] = [];

      for (const u of userList) {
        const em = u.email.trim().toLowerCase();
        seenEmails.add(em);
        const matchedIntern = internByEmail.get(em);
        const roleStr = String(u.role);
        rows.push({
          rowKey: `user-${u.id}`,
          kind: roleStr === "intern" && matchedIntern ? "intern" : "staff",
          id: roleStr === "intern" && matchedIntern ? matchedIntern.id : u.id,
          name: u.name,
          email: u.email,
          role: roleStr,
          isActive: u.is_active,
          statusLabel: u.is_active ? "Active" : "Inactive",
          statusFilterValue: u.is_active ? "active" : "inactive",
          statusVariant: u.is_active ? "active" : "danger",
          deactivationNote: u.deactivation_note,
          staffUser: roleStr === "intern" ? undefined : u,
        });
      }

      for (const intern of internList) {
        const em = intern.email.trim().toLowerCase();
        if (seenEmails.has(em)) continue;
        seenEmails.add(em);
        const activeIntern = intern.status === "active" || intern.status === "selected";
        rows.push({
          rowKey: `intern-${intern.id}`,
          kind: "intern",
          id: intern.id,
          name: intern.name,
          email: intern.email,
          role: "intern",
          isActive: activeIntern,
          statusLabel: formatInternStatusLabel(intern.status),
          statusFilterValue: activeIntern ? "active" : "inactive",
          statusVariant: internStatusVariant(intern.status),
          deactivationNote: intern.exit_note || null,
        });
      }

      setStaffUsers(userList);
      setPeopleRows(rows);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Failed to load users.");
      messages.fromError(err, "Failed to load users.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  useEffect(() => {
    const onInternUpdated = () => {
      loadUsers();
    };
    window.addEventListener("interntrack:intern-updated", onInternUpdated);
    return () => window.removeEventListener("interntrack:intern-updated", onInternUpdated);
  }, []);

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

      {loadError && peopleRows.length === 0 && (
        <div
          role="alert"
          className="rounded-xl border border-danger-border bg-danger-soft px-4 py-2.5 text-xs text-danger-ink"
        >
          {loadError}
        </div>
      )}

      <div className="surface-card">
        <DataTable<DirectoryPersonRow>
          rows={peopleRows}
          rowKey={(r) => r.rowKey}
          loading={loading}
          searchable
          searchPlaceholder="Search by name or email..."
          getSearchText={(r) => `${r.name} ${r.email} ${r.role}`}
          clientPagination
          pageSize={15}
          urlPrefix="users"
          columns={[
            {
              key: "name",
              header: "Full Name",
              sortValue: (r) => r.name,
              render: (r) => (
                <strong className="block max-w-44 truncate text-ink" title={r.name}>
                  {r.name}
                </strong>
              ),
            },
            {
              key: "email",
              header: "Email",
              sortValue: (r) => r.email,
              render: (r) => (
                <span className="block max-w-56 truncate text-ink-muted" title={r.email}>
                  {r.email}
                </span>
              ),
            },
            {
              key: "role",
              header: "Role",
              align: "left",
              headerClassName: "w-status-col",
              cellClassName: "w-status-col whitespace-nowrap",
              sortValue: (r) => r.role,
              filterOptions: [
                ...ROLE_OPTIONS,
                { value: "intern", label: "Intern" },
              ],
              filterMatch: (r, val) => r.role === val,
              render: (r) => (
                <StatusBadge
                  label={formatRoleLabel(r.role)}
                  variant={
                    r.role === "head"
                      ? "active"
                      : r.role === "manager"
                      ? "info"
                      : r.role === "mentor"
                      ? "cyan"
                      : "neutral"
                  }
                />
              ),
            },
            {
              key: "status",
              header: "Status",
              align: "left",
              headerClassName: "w-status-col",
              cellClassName: "w-status-col whitespace-nowrap",
              sortValue: (r) => r.statusFilterValue,
              filterOptions: [
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
              ],
              filterMatch: (r, val) => r.statusFilterValue === val,
              render: (r) => (
                <span
                  className="inline-flex items-center"
                  title={!r.isActive && r.deactivationNote ? r.deactivationNote : undefined}
                >
                  <StatusBadge label={r.statusLabel} variant={r.statusVariant} />
                </span>
              ),
            },
            {
              key: "actions",
              header: "Actions",
              align: "right",
              headerClassName: "w-64",
              cellClassName: "w-64 whitespace-nowrap",
              render: (r) =>
                r.staffUser ? (
                  <div className="flex items-center justify-end gap-2">
                    <div className="w-32 text-left">
                      <Select
                        ariaLabel={`Change role for ${r.staffUser.name}`}
                        compact
                        value={r.staffUser.role}
                        onChange={(val) => handleRoleChange(r.staffUser!, val)}
                        options={ROLE_OPTIONS}
                      />
                    </div>
                    <button
                      type="button"
                      title={r.staffUser.is_active ? "Deactivate" : "Reactivate"}
                      className={
                        r.staffUser.is_active
                          ? "btn-danger !h-control-sm !px-3"
                          : "btn-soft !h-control-sm !px-3"
                      }
                      onClick={() => handleToggleActive(r.staffUser!)}
                    >
                      {r.staffUser.is_active ? (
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
                ) : (
                  <div className="flex items-center justify-end">
                    <Link
                      to={`/interns/${r.id}`}
                      state={{ backgroundLocation: location }}
                      className="btn-soft !h-control-sm !px-3"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open profile
                    </Link>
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
              className="btn-secondary"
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
              className="inline-flex h-control-md items-center justify-center rounded-lg bg-danger px-3.5 text-xs font-semibold text-white transition hover:bg-danger-ink disabled:cursor-not-allowed disabled:opacity-50"
              onClick={async () => {
                if (!deactivateTarget) return;
                setDeactivating(true);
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
                  const name = deactivateTarget.name;
                  setDeactivateTarget(null);
                  messages.success(`Replaced mentor and deactivated ${name}.`);
                  await loadUsers();
                } catch (err) {
                  messages.fromError(err, "Failed to deactivate mentor.");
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
                  ...staffUsers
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
                          ...staffUsers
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
