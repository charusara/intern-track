import { Plus, UserCheck, UserX } from "lucide-react";
import React, { useEffect, useState } from "react";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { StatusBadge, formatRoleLabel } from "../../components/StatusBadge";
import { TealSelect } from "../../components/TealSelect";
import { ApiError, api } from "../../lib/api";
import type { User, UserRole } from "../../lib/types";

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "head", label: "Intern Head" },
  { value: "manager", label: "Manager" },
  { value: "mentor", label: "Mentor" },
  { value: "intern", label: "Intern" },
];

export function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>("mentor");
  const [saving, setSaving] = useState(false);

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

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await api.post("/people/users", {
        name: fullName.trim(),
        email: email.trim(),
        role,
      });
      setFullName("");
      setEmail("");
      setNotice("User added to allow-list.");
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add user.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">Users</h1>
        <p className="mt-0.5 text-xs text-ink-muted sm:text-sm">
          Manage allow-listed accounts and role permissions.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger-border border-l-4 border-l-danger bg-danger-soft px-4 py-2.5 text-xs text-danger-ink"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-primary-border bg-primary-soft px-4 py-2.5 text-xs text-primary-pressed">
          {notice}
        </div>
      )}

      <div className="surface-card">
        <form
          onSubmit={handleAddUser}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end"
        >
          <FormField label="Full Name" required>
            <input
              className="field-input"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full name"
              required
            />
          </FormField>
          <FormField label="Email" required>
            <input
              type="email"
              className="field-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="user@example.com"
              required
            />
          </FormField>
          <FormField label="Role" required>
            <TealSelect
              ariaLabel="Role"
              value={role}
              onChange={(val) => setRole(val as UserRole)}
              options={ROLE_OPTIONS}
            />
          </FormField>
          <button type="submit" className="btn-primary-gradient h-[38px]" disabled={saving}>
            <Plus className="h-4 w-4" />
            {saving ? "Adding..." : "Add User"}
          </button>
        </form>
      </div>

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
              key: "status",
              header: "Status",
              sortValue: (u) => (u.is_active ? "active" : "inactive"),
              filterOptions: [
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
              ],
              filterMatch: (u, val) => (u.is_active ? "active" : "inactive") === val,
              render: (u) => (
                <StatusBadge
                  label={u.is_active ? "Active" : "Inactive"}
                  variant={u.is_active ? "active" : "danger"}
                />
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
                      onChange={async (val) => {
                        setError(null);
                        try {
                          await api.patch(`/people/users/${u.id}`, { role: val });
                          await loadUsers();
                        } catch (err) {
                          setError(err instanceof ApiError ? err.message : "Failed to update role.");
                        }
                      }}
                      options={ROLE_OPTIONS}
                    />
                  </div>
                  <button
                    type="button"
                    title={u.is_active ? "Deactivate" : "Reactivate"}
                    className={u.is_active ? "btn-danger px-2.5 py-1 text-xs" : "btn-soft px-2.5 py-1 text-xs"}
                    onClick={async () => {
                      setError(null);
                      try {
                        await api.patch(`/people/users/${u.id}`, { is_active: !u.is_active });
                        await loadUsers();
                      } catch (err) {
                        setError(err instanceof ApiError ? err.message : "Failed to update status.");
                      }
                    }}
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
    </div>
  );
}
