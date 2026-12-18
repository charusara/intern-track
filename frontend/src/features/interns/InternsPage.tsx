import {
  ArrowDownUp,
  Download,
  MoreVertical,
  Plus,
  Search,
  Shuffle,
  Users,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import {
  StatusBadge,
  formatInternStatusLabel,
  formatRoleLabel,
  internStatusVariant,
} from "../../components/StatusBadge";
import { TealSelect } from "../../components/TealSelect";
import { ApiError, api, downloadInternsCsv } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import type {
  Batch,
  Intern,
  InternStatus,
  MentorWithInterns,
  PaginatedInterns,
  User,
  UserRole,
} from "../../lib/types";
import { InternDetailModal } from "./InternDetailModal";
import { MentorAllocationModal } from "./MentorAllocationModal";

const STATUS_OPTIONS: InternStatus[] = [
  "upcoming",
  "active",
  "on_hold",
  "completed",
  "withdrawn",
  "terminated",
];

export function InternsPage() {
  const { user } = useAuth();
  const role = user?.role ?? "intern";
  const isHeadOrManager = role === "head" || role === "manager";
  const canViewHierarchy = isHeadOrManager || role === "mentor";

  const [batches, setBatches] = useState<Batch[]>([]);
  const [mentorsList, setMentorsList] = useState<MentorWithInterns[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [mentors, setMentors] = useState<User[]>([]);
  const [allPermittedInterns, setAllPermittedInterns] = useState<Intern[]>([]);

  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterMentorId, setFilterMentorId] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [paged, setPaged] = useState<PaginatedInterns>({
    items: [],
    total: 0,
    page: 1,
    page_size: 15,
    pages: 1,
  });
  const [loading, setLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedInternId, setSelectedInternId] = useState<number | null>(null);
  const [allocationModalOpen, setAllocationModalOpen] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminTab, setAdminTab] = useState<"users" | "batches">("users");
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const [internModalOpen, setInternModalOpen] = useState(false);
  const [editingIntern, setEditingIntern] = useState<Intern | null>(null);
  const [iCode, setICode] = useState("");
  const [iName, setIName] = useState("");
  const [iEmail, setIEmail] = useState("");
  const [iBatchId, setIBatchId] = useState("");
  const [iStatus, setIStatus] = useState<InternStatus>("active");
  const [iMentorId, setIMentorId] = useState("");
  const [iSecondMentorId, setISecondMentorId] = useState("");
  const [iStart, setIStart] = useState(new Date().toISOString().slice(0, 10));
  const [iEnd, setIEnd] = useState("");
  const [formSaving, setFormSaving] = useState(false);

  const [uEmail, setUEmail] = useState("");
  const [uName, setUName] = useState("");
  const [uRole, setURole] = useState<UserRole>("mentor");

  const [bName, setBName] = useState("");
  const [bYear, setBYear] = useState(2026);
  const [bStart, setBStart] = useState("2027-02-01");
  const [bEnd, setBEnd] = useState("");

  async function loadMasterData() {
    const [bList, mFilterList, permitted] = await Promise.all([
      api.get<Batch[]>("/people/batches?include_inactive=true"),
      api.get<MentorWithInterns[]>("/people/mentors"),
      api.get<Intern[]>("/people/interns?include_inactive=true"),
    ]);
    setBatches(bList);
    setMentorsList(mFilterList);
    setAllPermittedInterns(permitted);

    if (isHeadOrManager) {
      const uList = await api.get<User[]>("/people/users?include_inactive=true");
      setUsers(uList);
      setMentors(uList.filter((u) => u.role === "mentor" && u.is_active));
    }
  }

  async function loadInterns(targetPage = page, targetSize = pageSize) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        page_size: String(targetSize),
        sort_by: sortBy,
        sort_dir: sortDir,
        include_inactive: "true",
      });
      if (search.trim()) params.set("search", search.trim());
      if (filterStatus) params.set("status", filterStatus);
      if (filterMentorId) params.set("mentor_id", filterMentorId);

      const res = await api.get<PaginatedInterns>(`/people/interns/search?${params.toString()}`);
      setPaged(res);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to reach the InternTrack server. Verify the backend API is running and retry."
      );
    } finally {
      setLoading(false);
    }
  }

  function retryLoadAll() {
    setError(null);
    loadMasterData().catch((err) =>
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to load cohort metadata from the InternTrack server."
      )
    );
    loadInterns(page, pageSize);
  }

  useEffect(() => {
    loadMasterData().catch((err) =>
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to load cohort metadata from the InternTrack server."
      )
    );
  }, []);

  useEffect(() => {
    loadInterns(page, pageSize);
  }, [page, pageSize, sortBy, sortDir, filterStatus, filterMentorId, search]);

  function openCreateInternModal() {
    setEditingIntern(null);
    setICode("");
    setIName("");
    setIEmail("");
    setIBatchId(batches[0] ? String(batches[0].id) : "");
    setIStatus("active");
    setIMentorId("");
    setISecondMentorId("");
    setIStart(new Date().toISOString().slice(0, 10));
    setIEnd("");
    setInternModalOpen(true);
  }

  function openEditInternModal(intern: Intern) {
    setEditingIntern(intern);
    setICode(intern.intern_code || "");
    setIName(intern.name);
    setIEmail(intern.email);
    setIBatchId(intern.batch_id ? String(intern.batch_id) : "");
    setIStatus(intern.status);
    setIMentorId(intern.mentor_id ? String(intern.mentor_id) : "");
    setISecondMentorId(intern.second_mentor_id ? String(intern.second_mentor_id) : "");
    setIStart(intern.start_date);
    setIEnd(intern.end_date || "");
    setInternModalOpen(true);
  }

  async function handleSaveIntern(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (iEnd && iEnd < iStart) {
      setError("End date cannot be earlier than start date.");
      return;
    }
    setFormSaving(true);
    try {
      const payload = {
        intern_code: iCode.trim() || null,
        name: iName.trim(),
        email: iEmail.trim(),
        batch_id: iBatchId ? Number(iBatchId) : null,
        mentor_id: iMentorId ? Number(iMentorId) : null,
        second_mentor_id: iSecondMentorId ? Number(iSecondMentorId) : null,
        start_date: iStart,
        end_date: iEnd || null,
      };
      if (editingIntern) {
        await api.patch(`/people/interns/${editingIntern.id}`, payload);
        setNotice(`Updated intern record for ${iName}.`);
      } else {
        await api.post("/people/interns", { ...payload, status: iStatus });
        setNotice(`Added intern ${iName}.`);
      }
      setInternModalOpen(false);
      await Promise.all([loadInterns(page, pageSize), loadMasterData()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save intern.");
    } finally {
      setFormSaving(false);
    }
  }

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.post("/people/users", {
        email: uEmail.trim(),
        name: uName.trim(),
        role: uRole,
      });
      setUEmail("");
      setUName("");
      setNotice("User added to allow-list.");
      await loadMasterData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add user.");
    }
  }

  async function handleAddBatch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.post("/people/batches", {
        name: bName.trim(),
        programme_year: bYear,
        start_date: bStart,
        end_date: bEnd || null,
      });
      setBName("");
      setBEnd("");
      setNotice("Batch created.");
      await loadMasterData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create batch.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">Interns</h1>
          <p className="mt-0.5 text-xs text-ink-muted sm:text-sm">
            Manage intern profiles, mentor allocations, and scoring.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canViewHierarchy && (
            <button
              type="button"
              className="btn-secondary h-9 w-9 p-0"
              title="Mentor Allocation"
              aria-label="Mentor Allocation"
              onClick={() => setAllocationModalOpen(true)}
            >
              <Shuffle className="h-4 w-4" />
            </button>
          )}
          {isHeadOrManager && (
            <>
              <button
                type="button"
                className="btn-secondary h-9 w-9 p-0"
                title="Export CSV"
                aria-label="Export CSV"
                onClick={() => downloadInternsCsv(null, filterStatus || undefined)}
              >
                <Download className="h-4 w-4" />
              </button>

              <div className="relative">
                <button
                  type="button"
                  className="btn-secondary h-9 w-9 p-0"
                  title="More actions"
                  aria-label="More actions"
                  onClick={() => setMoreMenuOpen((p) => !p)}
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
                {moreMenuOpen && (
                  <div className="absolute right-0 top-full z-30 mt-1 w-44 rounded-lg border border-border-subtle bg-surface p-1 shadow-dropdown">
                    <Link
                      to="/users"
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink hover:bg-primary-soft hover:text-primary-pressed"
                      onClick={() => setMoreMenuOpen(false)}
                    >
                      <Users className="h-3.5 w-3.5" />
                      Users
                    </Link>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink hover:bg-primary-soft hover:text-primary-pressed"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setAdminModalOpen(true);
                      }}
                    >
                      <Users className="h-3.5 w-3.5" />
                      Users & Batches
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="btn-primary-gradient px-3 py-1.5 text-xs sm:text-sm"
                onClick={openCreateInternModal}
              >
                <Plus className="h-4 w-4" />
                Add Intern
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-border border-l-4 border-l-danger bg-danger-soft px-4 py-2.5 text-xs text-danger-ink"
        >
          <span>{error}</span>
          <button type="button" className="btn-danger px-2.5 py-1 text-xs" onClick={retryLoadAll}>
            Retry
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-primary-border bg-primary-soft px-4 py-2.5 text-xs text-primary-pressed">
          {notice}
        </div>
      )}

      {/* Compact Responsive Filter Toolbar */}
      <div className="surface-card">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          <FormField label="Search">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                className="field-input pl-8"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Name, ID, or mentor..."
              />
            </div>
          </FormField>

          <FormField label="Status">
            <TealSelect
              ariaLabel="Status Filter"
              value={filterStatus}
              onChange={(val) => {
                setFilterStatus(val);
                setPage(1);
              }}
              options={[
                { value: "", label: "All Statuses" },
                ...STATUS_OPTIONS.map((s) => ({
                  value: s,
                  label: formatInternStatusLabel(s),
                })),
              ]}
            />
          </FormField>

          <FormField label="Sort">
            <div className="flex gap-1.5">
              <div className="min-w-0 flex-1">
                <TealSelect
                  ariaLabel="Sort By"
                  value={sortBy}
                  onChange={(val) => setSortBy(val)}
                  options={[
                    { value: "name", label: "Name" },
                    { value: "intern_code", label: "Intern ID" },
                    { value: "status", label: "Status" },
                  ]}
                />
              </div>
              <button
                type="button"
                className="btn-secondary h-[38px] shrink-0 px-2.5 text-xs"
                aria-label="Toggle sort direction"
                title={sortDir === "asc" ? "Ascending" : "Descending"}
                onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
              >
                <ArrowDownUp className="h-3.5 w-3.5" />
                <span>{sortDir === "asc" ? "Asc" : "Desc"}</span>
              </button>
            </div>
          </FormField>

          <FormField label="Mentor">
            <TealSelect
              ariaLabel="Filter by Mentor"
              searchPlaceholder="Search mentor..."
              emptyMessage="No results"
              value={filterMentorId}
              onChange={(val) => {
                setFilterMentorId(val);
                setPage(1);
              }}
              options={[
                { value: "", label: "All Mentors" },
                ...mentorsList.map((m) => ({
                  value: String(m.id),
                  label: m.name,
                  meta: m.interns.slice(0, 3).map((i) => i.name).join(", "),
                  keywords: m.interns.map((i) => i.name).join(" "),
                })),
              ]}
            />
          </FormField>

          <FormField label="Quick Jump">
            <TealSelect
              ariaLabel="Quick Jump to Intern"
              resetAfterSelect
              placeholder="Jump to intern..."
              searchPlaceholder="Search intern..."
              emptyMessage="No results"
              value=""
              onChange={(val) => {
                if (val) setSelectedInternId(Number(val));
              }}
              options={allPermittedInterns.map((i) => ({
                value: String(i.id),
                label: `${i.intern_code || `#${i.id}`} · ${i.name}`,
                meta: i.mentor_name || i.email,
                keywords: `${i.name} ${i.intern_code || ""} ${i.email}`,
              }))}
            />
          </FormField>
        </div>
      </div>

      {/* Interns Table */}
      <div className="surface-card">
        <DataTable
          rows={paged.items}
          rowKey={(i) => i.id}
          loading={loading}
          onRowClick={(i) => setSelectedInternId(i.id)}
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={(key) => {
            if (sortBy === key) {
              setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
            } else {
              setSortBy(key);
              setSortDir("asc");
            }
          }}
          page={paged.page}
          pages={paged.pages}
          total={paged.total}
          pageSize={pageSize}
          onPageChange={(next) => setPage(next)}
          onPageSizeChange={(nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          }}
          columns={[
            {
              key: "code",
              header: "Intern ID",
              sortKey: "intern_code",
              cellClassName: "whitespace-nowrap",
              render: (i) => (
                <strong className="text-primary-pressed">{i.intern_code || `#${i.id}`}</strong>
              ),
            },
            {
              key: "name",
              header: "Intern",
              sortKey: "name",
              render: (i) => (
                <div className="min-w-0">
                  <div className="font-semibold text-ink">{i.name}</div>
                  <div className="hidden text-xs text-ink-muted sm:block">
                    {i.email} {i.batch_name ? `· ${i.batch_name}` : ""}
                  </div>
                </div>
              ),
            },
            {
              key: "status",
              header: "Status",
              sortKey: "status",
              render: (i) => (
                <StatusBadge
                  label={formatInternStatusLabel(i.status)}
                  variant={internStatusVariant(i.status)}
                />
              ),
            },
            {
              key: "mentor",
              header: "Mentor(s)",
              render: (i) => (
                <div className="text-sm">
                  <div className="text-ink">{i.mentor_name || "Unassigned"}</div>
                  {i.second_mentor_name && (
                    <div className="text-xs text-ink-muted">2nd: {i.second_mentor_name}</div>
                  )}
                </div>
              ),
            },
            ...(isHeadOrManager
              ? [
                  {
                    key: "dept_alloc",
                    header: "Dept Allocation",
                    headerClassName: "hidden md:table-cell",
                    cellClassName: "hidden md:table-cell",
                    render: (i: Intern) =>
                      i.department_allocation ? (
                        <StatusBadge label={i.department_allocation} variant="info" />
                      ) : (
                        <span className="text-xs text-ink-muted">Pending</span>
                      ),
                  },
                ]
              : []),
            {
              key: "actions",
              header: "Actions",
              cellClassName: "whitespace-nowrap",
              render: (i) => (
                <div
                  className="flex items-center gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className="btn-soft px-2.5 py-1 text-xs"
                    onClick={() => setSelectedInternId(i.id)}
                  >
                    Open Profile
                  </button>
                  {isHeadOrManager && (
                    <button
                      type="button"
                      className="btn-secondary px-2.5 py-1 text-xs"
                      onClick={() => openEditInternModal(i)}
                    >
                      Edit
                    </button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </div>

      {/* Add / Edit Intern Modal */}
      <Modal
        open={internModalOpen}
        title={editingIntern ? `Edit Intern: ${editingIntern.name}` : "Add Intern"}
        onClose={() => setInternModalOpen(false)}
      >
        <form onSubmit={handleSaveIntern} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Full Name" required>
              <input
                className="field-input"
                value={iName}
                onChange={(e) => setIName(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Email Address" required>
              <input
                type="email"
                className="field-input"
                value={iEmail}
                onChange={(e) => setIEmail(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Intern ID" hint="Auto-generated if blank">
              <input
                className="field-input"
                value={iCode}
                onChange={(e) => setICode(e.target.value)}
                placeholder="INT-2027-001"
              />
            </FormField>
            <FormField label="Batch">
              <TealSelect
                ariaLabel="Batch"
                value={iBatchId}
                onChange={(val) => setIBatchId(val)}
                options={[
                  { value: "", label: "2026 Batch" },
                  ...batches.map((b) => ({ value: String(b.id), label: b.name })),
                ]}
              />
            </FormField>
            <FormField label="First Mentor">
              <TealSelect
                ariaLabel="First Mentor"
                searchPlaceholder="Search mentor..."
                value={iMentorId}
                onChange={(val) => setIMentorId(val)}
                options={[
                  { value: "", label: "Unassigned" },
                  ...mentors.map((m) => ({ value: String(m.id), label: m.name })),
                ]}
              />
            </FormField>
            <FormField label="Second Mentor">
              <TealSelect
                ariaLabel="Second Mentor"
                searchPlaceholder="Search mentor..."
                value={iSecondMentorId}
                onChange={(val) => setISecondMentorId(val)}
                options={[
                  { value: "", label: "None" },
                  ...mentors.map((m) => ({ value: String(m.id), label: m.name })),
                ]}
              />
            </FormField>
            {!editingIntern && (
              <FormField label="Initial Status" required>
                <TealSelect
                  ariaLabel="Initial Status"
                  value={iStatus}
                  onChange={(val) => setIStatus(val as InternStatus)}
                  options={[
                    { value: "upcoming", label: "Upcoming" },
                    { value: "active", label: "Active" },
                    { value: "on_hold", label: "On Hold" },
                  ]}
                />
              </FormField>
            )}
            <FormField label="Programme Start Date" required>
              <input
                type="date"
                className="field-input"
                value={iStart}
                onChange={(e) => setIStart(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Expected End Date">
              <input
                type="date"
                className="field-input"
                value={iEnd}
                onChange={(e) => setIEnd(e.target.value)}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setInternModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary-gradient" disabled={formSaving}>
              {formSaving ? "Saving..." : editingIntern ? "Save Changes" : "Create Intern"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Users & Batches Modal */}
      <Modal
        open={adminModalOpen}
        title="Users & Batches"
        onClose={() => setAdminModalOpen(false)}
        wide
      >
        <div className="space-y-4">
          <div className="inline-flex gap-1 rounded-lg border border-border-subtle bg-surface-subtle p-1">
            <button
              type="button"
              onClick={() => setAdminTab("users")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                adminTab === "users"
                  ? "bg-surface text-primary-pressed shadow-sm font-semibold"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Users & Roles
            </button>
            <button
              type="button"
              onClick={() => setAdminTab("batches")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                adminTab === "batches"
                  ? "bg-surface text-primary-pressed shadow-sm font-semibold"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Batches
            </button>
          </div>

          {adminTab === "users" && (
            <div className="space-y-4">
              <form
                onSubmit={handleAddUser}
                className="rounded-xl border border-border-subtle bg-surface-subtle p-3.5 space-y-3"
              >
                <div className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                  Add Authorized User
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 items-end">
                  <FormField label="Full Name" required>
                    <input
                      className="field-input"
                      value={uName}
                      onChange={(e) => setUName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label="Email" required>
                    <input
                      type="email"
                      className="field-input"
                      value={uEmail}
                      onChange={(e) => setUEmail(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label="Role" required>
                    <TealSelect
                      ariaLabel="Role"
                      value={uRole}
                      onChange={(val) => setURole(val as UserRole)}
                      options={[
                        { value: "head", label: "Intern Head" },
                        { value: "manager", label: "Manager" },
                        { value: "mentor", label: "Mentor" },
                        { value: "intern", label: "Intern" },
                      ]}
                    />
                  </FormField>
                  <button type="submit" className="btn-primary-gradient h-[38px]">
                    Add User
                  </button>
                </div>
              </form>

              <DataTable
                rows={users}
                rowKey={(u) => u.id}
                searchable
                searchPlaceholder="Search users..."
                columns={[
                  {
                    key: "name",
                    header: "Name",
                    sortValue: (u) => u.name,
                    render: (u) => <strong>{u.name}</strong>,
                  },
                  {
                    key: "email",
                    header: "Email",
                    sortValue: (u) => u.email,
                    render: (u) => u.email,
                  },
                  {
                    key: "role",
                    header: "Role",
                    sortValue: (u) => u.role,
                    render: (u) => <StatusBadge label={formatRoleLabel(u.role)} variant="info" />,
                  },
                  {
                    key: "active",
                    header: "Status",
                    render: (u) => (
                      <StatusBadge
                        label={u.is_active ? "Active" : "Inactive"}
                        variant={u.is_active ? "active" : "danger"}
                      />
                    ),
                  },
                  {
                    key: "action",
                    header: "Action",
                    render: (u) => (
                      <button
                        type="button"
                        className={u.is_active ? "btn-danger text-xs" : "btn-secondary text-xs"}
                        onClick={async () => {
                          try {
                            await api.patch(`/people/users/${u.id}`, { is_active: !u.is_active });
                            await loadMasterData();
                          } catch (err) {
                            setError(err instanceof ApiError ? err.message : "Update failed.");
                          }
                        }}
                      >
                        {u.is_active ? "Deactivate" : "Reactivate"}
                      </button>
                    ),
                  },
                ]}
              />
            </div>
          )}

          {adminTab === "batches" && (
            <div className="space-y-4">
              <form
                onSubmit={handleAddBatch}
                className="rounded-xl border border-border-subtle bg-surface-subtle p-3.5 space-y-3"
              >
                <div className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                  Create Batch
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-5 items-end">
                  <FormField label="Name" required>
                    <input
                      className="field-input"
                      value={bName}
                      onChange={(e) => setBName(e.target.value)}
                      placeholder="2026 Batch"
                      required
                    />
                  </FormField>
                  <FormField label="Year" required>
                    <input
                      type="number"
                      className="field-input"
                      value={bYear}
                      onChange={(e) => setBYear(Number(e.target.value))}
                      required
                    />
                  </FormField>
                  <FormField label="Start Date" required>
                    <input
                      type="date"
                      className="field-input"
                      value={bStart}
                      onChange={(e) => setBStart(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label="End Date">
                    <input
                      type="date"
                      className="field-input"
                      value={bEnd}
                      onChange={(e) => setBEnd(e.target.value)}
                    />
                  </FormField>
                  <button type="submit" className="btn-primary-gradient h-[38px]">
                    Create Batch
                  </button>
                </div>
              </form>

              <DataTable
                rows={batches}
                rowKey={(b) => b.id}
                columns={[
                  { key: "name", header: "Name", render: (b) => <strong>{b.name}</strong> },
                  { key: "year", header: "Year", render: (b) => b.programme_year },
                  {
                    key: "start_date",
                    header: "Start Date",
                    render: (b) => (
                      <input
                        type="date"
                        className="field-input py-1 text-xs w-40"
                        defaultValue={b.start_date}
                        onBlur={async (e) => {
                          const val = e.target.value;
                          if (!val || val === b.start_date) return;
                          try {
                            await api.patch(`/people/batches/${b.id}`, { start_date: val });
                            setNotice(`Updated ${b.name} start date.`);
                            await loadMasterData();
                          } catch (err) {
                            setError(err instanceof ApiError ? err.message : "Update failed.");
                          }
                        }}
                      />
                    ),
                  },
                  {
                    key: "end_date",
                    header: "End Date",
                    render: (b) => b.end_date || "Ongoing",
                  },
                ]}
              />
            </div>
          )}
        </div>
      </Modal>

      <InternDetailModal
        internId={selectedInternId}
        mentors={mentors}
        onClose={() => setSelectedInternId(null)}
        onUpdated={() => {
          loadInterns(page, pageSize);
          loadMasterData();
        }}
      />

      <MentorAllocationModal
        open={allocationModalOpen}
        onClose={() => setAllocationModalOpen(false)}
        onUpdated={() => {
          loadInterns(page, pageSize);
          loadMasterData();
        }}
      />
    </div>
  );
}
