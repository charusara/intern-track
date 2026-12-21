import {
  AlertTriangle,
  ArrowDownUp,
  ExternalLink,
  FileSpreadsheet,
  MoreVertical,
  Plus,
  Search,
  Shuffle,
  Users,
} from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useConfirm } from "../../components/ConfirmDialog";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import {
  StatusBadge,
  formatInternStatusLabel,
  internStatusVariant,
} from "../../components/StatusBadge";
import { Select } from "../../components/Select";
import { Button, PageHeader } from "../../components/ui";
import { ApiError, api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useBatch } from "../../lib/batch";
import type {
  Intern,
  InternStatus,
  PaginatedInterns,
  UnassignedShuffleStatus,
  User,
} from "../../lib/types";
import { AddPersonModal } from "../people/AddPersonModal";
import { PastePeopleModal } from "../people/PastePeopleModal";
import { InternDetailModal } from "./InternDetailModal";
import { MentorAllocationModal } from "./MentorAllocationModal";

const STATUS_OPTIONS: InternStatus[] = [
  "selected",
  "active",
  "completed",
  "resigned",
  "terminated",
];

export function InternsPage() {
  const { user } = useAuth();
  const { batches, selectedBatchId, selectedBatch, refreshBatches } = useBatch();
  const confirm = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();
  const { internId: routeParamId } = useParams<{ internId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const role = user?.role ?? "mentor";
  const isHeadOrManager = role === "head" || role === "manager";
  const canViewHierarchy = isHeadOrManager || role === "mentor";

  const [mentors, setMentors] = useState<User[]>([]);
  const [unassignedBanner, setUnassignedBanner] = useState<UnassignedShuffleStatus | null>(null);

  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState(searchParams.get("status") || "");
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

  const openFromParam = searchParams.get("open");
  const resolvedRouteId = routeParamId ? Number(routeParamId) : openFromParam ? Number(openFromParam) : null;
  const [selectedInternId, setSelectedInternId] = useState<number | null>(
    resolvedRouteId && Number.isFinite(resolvedRouteId) ? resolvedRouteId : null
  );

  useEffect(() => {
    setSelectedInternId(resolvedRouteId && Number.isFinite(resolvedRouteId) ? resolvedRouteId : null);
  }, [resolvedRouteId]);
  const [allocationModalOpen, setAllocationModalOpen] = useState(false);
  const [addPersonOpen, setAddPersonOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [exitedOpen, setExitedOpen] = useState(() => searchParams.get("view") === "exited");
  const [exitedInterns, setExitedInterns] = useState<Intern[]>([]);

  useEffect(() => {
    if (searchParams.get("view") === "exited") {
      setExitedOpen(true);
      const qs = selectedBatchId !== null ? `?batch_id=${selectedBatchId}` : "";
      api
        .get<Intern[]>(`/people/interns/exited${qs}`)
        .then((rows) => setExitedInterns(rows))
        .catch(() => setExitedInterns([]));
    }
  }, [searchParams, selectedBatchId]);

  // Batch creation & editing state
  const [bName, setBName] = useState("");
  const [bYear, setBYear] = useState(2026);
  const [bStart, setBStart] = useState(new Date().toISOString().slice(0, 10));
  const [bEnd, setBEnd] = useState("");
  const [bCurrent, setBCurrent] = useState(true);
  const [editingBatchId, setEditingBatchId] = useState<number | null>(null);
  const [editBatchStart, setEditBatchStart] = useState("");
  const [editBatchEnd, setEditBatchEnd] = useState("");

  const loadMasterData = useCallback(async () => {
    if (isHeadOrManager) {
      const [uList, unres] = await Promise.all([
        api.get<User[]>("/people/users?include_inactive=false&role=mentor"),
        api.get<UnassignedShuffleStatus>(
          `/rotation/unassigned-status${
            selectedBatchId !== null ? `?batch_id=${selectedBatchId}` : ""
          }`
        ),
      ]);
      setMentors(uList);
      setUnassignedBanner(unres);
    }
  }, [isHeadOrManager, selectedBatchId]);

  const loadInterns = useCallback(
    async (targetPage = page, targetSize = pageSize) => {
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
        if (selectedBatchId !== null) params.set("batch_id", String(selectedBatchId));
        if (search.trim()) params.set("search", search.trim());
        if (filterStatus) params.set("status", filterStatus);
        if (filterMentorId) params.set("mentor_id", filterMentorId);
        const res = await api.get<PaginatedInterns>(`/people/interns/search?${params.toString()}`);
        setPaged(res);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load interns.");
      } finally {
        setLoading(false);
      }
    },
    [page, pageSize, sortBy, sortDir, selectedBatchId, search, filterStatus, filterMentorId]
  );

  useEffect(() => {
    const paramStatus = searchParams.get("status");
    if (paramStatus !== null && paramStatus !== filterStatus) {
      setFilterStatus(paramStatus);
    }
    const paramOpen = searchParams.get("open");
    if (paramOpen) {
      setSelectedInternId(Number(paramOpen));
    }
  }, [searchParams]);

  useEffect(() => {
    loadMasterData().catch(() => {});
  }, [loadMasterData]);

  useEffect(() => {
    loadInterns(page, pageSize);
  }, [loadInterns, page, pageSize]);

  async function refreshAll() {
    await Promise.all([loadInterns(page, pageSize), loadMasterData()]);
  }

  async function handleCreateBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!bName.trim() || !bStart) return;
    await confirm({
      title: `Create batch "${bName.trim()}"?`,
      description: bCurrent
        ? `Creates ${bName.trim()} (${bStart}) and sets it as the current active batch.`
        : `Creates ${bName.trim()} (${bStart}).`,
      confirmLabel: "Create batch",
      successMessage: `Created batch ${bName.trim()}.`,
      onConfirm: async () => {
        await api.post("/people/batches", {
          name: bName.trim(),
          programme_year: bYear,
          start_date: bStart,
          end_date: bEnd || null,
          is_current: bCurrent,
        });
        setBName("");
        setBEnd("");
        setBatchModalOpen(false);
        await refreshBatches();
        await refreshAll();
      },
    });
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Interns"
        subtitle={`${selectedBatch ? selectedBatch.name : "All batches"} · ${paged.total} intern(s)`}
        action={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                setExitedOpen(true);
                try {
                  const qs = selectedBatchId !== null ? `?batch_id=${selectedBatchId}` : "";
                  const rows = await api.get<Intern[]>(`/people/interns/exited${qs}`);
                  setExitedInterns(rows);
                } catch {
                  setExitedInterns([]);
                }
              }}
            >
              Exited interns
            </Button>

            {canViewHierarchy && (
              <Button variant="secondary" size="sm" onClick={() => setAllocationModalOpen(true)}>
                <Shuffle className="h-3.5 w-3.5 text-steel" aria-hidden="true" />
                Shuffle / Allocation
              </Button>
            )}

            {isHeadOrManager && (
              <>
                <Button variant="primary" size="sm" onClick={() => setAddPersonOpen(true)}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Person
                </Button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setMoreMenuOpen((prev) => !prev)}
                    title="More actions"
                    aria-label="More actions"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-strong bg-surface text-ink hover:border-sapphire hover:bg-ice"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>
                  {moreMenuOpen && (
                    <div className="absolute right-0 top-full z-30 mt-1.5 w-48 rounded-xl border border-border-subtle bg-surface p-1.5 text-xs shadow-modal">
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-ink hover:bg-ice/60"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setPasteOpen(true);
                        }}
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 text-steel" />
                        Paste from Excel
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-ink hover:bg-ice/60"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setBatchModalOpen(true);
                        }}
                      >
                        <Users className="h-3.5 w-3.5 text-steel" />
                        Manage Batches
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        }
      />

      {/* Unassigned Interns After Existing Shuffle Banner */}
      {isHeadOrManager &&
        unassignedBanner &&
        unassignedBanner.has_existing_shuffle &&
        unassignedBanner.unassigned_count > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-border bg-amber-soft px-4 py-2.5 text-xs text-amber-ink">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber" />
              <span>
                <strong>{unassignedBanner.unassigned_count} intern(s) not assigned</strong> since
                the last shuffle.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAllocationModalOpen(true)}
                className="rounded-lg border border-amber bg-surface px-2.5 py-1 font-semibold text-amber-ink hover:bg-amber-soft"
              >
                Reshuffle / Assign
              </button>
            </div>
          </div>
        )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger-border bg-danger-soft px-4 py-2.5 text-xs text-danger-ink"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-primary-border bg-primary-soft px-4 py-2.5 text-xs text-primary-pressed">
          {notice}
        </div>
      )}

      {/* Search, Status, Sort, Mentor Filter (no Export CSV, no Quick Jump) */}
      <div className="surface-card space-y-3">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative lg:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
            <input
              type="search"
              className="field-input pl-9 text-xs"
              placeholder="Search name, ID, email, mentor..."
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
            />
          </div>

          <div className="lg:col-span-2">
            <Select
              ariaLabel="Filter status"
              value={filterStatus}
              onChange={(v) => {
                setPage(1);
                setFilterStatus(v);
              }}
              options={[
                { value: "", label: "All statuses" },
                ...STATUS_OPTIONS.map((s) => ({
                  value: s,
                  label: formatInternStatusLabel(s),
                })),
              ]}
            />
          </div>

          <div className="flex items-center gap-1 lg:col-span-3">
            <div className="flex-1">
              <Select
                ariaLabel="Sort by"
                value={sortBy}
                onChange={(v) => setSortBy(v)}
                options={[
                  { value: "name", label: "Sort: Name" },
                  { value: "intern_code", label: "Sort: Intern ID" },
                  { value: "start_date", label: "Sort: Start Date" },
                  { value: "status", label: "Sort: Status" },
                ]}
              />
            </div>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
              title={`Direction: ${sortDir.toUpperCase()}`}
              aria-label={`Sort direction ${sortDir.toUpperCase()}`}
              className="inline-flex h-[38px] items-center gap-1 rounded-lg border border-border-strong bg-surface px-2.5 text-xs font-medium text-ink hover:border-sapphire"
            >
              <ArrowDownUp className="h-3.5 w-3.5" />
              <span className="uppercase">{sortDir}</span>
            </button>
          </div>

          {isHeadOrManager && (
            <div className="lg:col-span-3">
              <Select
                ariaLabel="Filter mentor"
                value={filterMentorId}
                onChange={(v) => {
                  setPage(1);
                  setFilterMentorId(v);
                }}
                options={[
                  { value: "", label: "All mentors" },
                  ...mentors.map((m) => ({ value: String(m.id), label: m.name })),
                ]}
              />
            </div>
          )}
        </div>

        <DataTable<Intern>
          rows={paged.items}
          rowKey={(i) => i.id}
          loading={loading}
          onRowClick={(i) =>
            navigate(`/interns/${i.id}`, { state: { backgroundLocation: location } })
          }
          emptyMessage="No interns found matching your search or filters."
          page={paged.page}
          pages={paged.pages}
          total={paged.total}
          pageSize={paged.page_size}
          onPageChange={(p: number) => setPage(p)}
          onPageSizeChange={(ps: number) => {
            setPageSize(ps);
            setPage(1);
          }}
          columns={[
            {
              key: "code",
              header: "Intern ID",
              render: (i) => (
                <span className="font-mono text-xs font-semibold text-primary-pressed whitespace-nowrap">
                  {i.intern_code || "—"}
                </span>
              ),
            },
            {
              key: "name",
              header: "Intern",
              render: (i) => (
                <div>
                  <div className="font-semibold text-ink">{i.name}</div>
                  <div className="hidden text-[11px] text-ink-muted sm:block">{i.email}</div>
                </div>
              ),
            },
            {
              key: "status",
              header: "Status",
              render: (i) => (
                <StatusBadge
                  label={formatInternStatusLabel(i.status)}
                  variant={internStatusVariant(i.status)}
                  showIcon
                />
              ),
            },
            {
              key: "mentor",
              header: "Current Mentor",
              render: (i) => (
                <span className="text-xs text-ink">{i.mentor_name || "Unassigned"}</span>
              ),
            },
            {
              key: "actions",
              header: "Action",
              cellClassName: "whitespace-nowrap text-right",
              render: (i) => (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedInternId(i.id);
                  }}
                  className="btn-soft px-2.5 py-1 text-xs"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open
                </button>
              ),
            },
          ]}
        />
      </div>

      {/* Unified Add Person & Paste from Excel */}
      <AddPersonModal
        open={addPersonOpen}
        defaultRole="intern"
        onClose={() => setAddPersonOpen(false)}
        onCreated={async () => {
          setNotice("Person saved.");
          await refreshAll();
        }}
      />

      <PastePeopleModal
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        onImported={async () => {
          setNotice("Imported pasted rows.");
          await refreshAll();
        }}
      />

      {/* Manage Batches Modal */}
      <Modal
        open={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
        title="Manage Batches"
      >
        <div className="space-y-4 text-xs">
          <form onSubmit={handleCreateBatch} className="space-y-3 rounded-xl border border-border-subtle bg-surface-subtle p-3">
            <div className="font-bold text-ink">Create New Batch</div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <FormField label="Batch Name" required>
                <input
                  className="field-input"
                  value={bName}
                  onChange={(e) => setBName(e.target.value)}
                  placeholder="e.g. Batch 2026"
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
              <FormField label="End Date" required>
                <input
                  type="date"
                  className="field-input"
                  value={bEnd}
                  onChange={(e) => setBEnd(e.target.value)}
                  required
                />
              </FormField>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={bCurrent}
                onChange={(e) => setBCurrent(e.target.checked)}
              />
              <span>Mark as Current Batch</span>
            </label>
            <div className="flex justify-end">
              <button type="submit" className="btn-primary-gradient px-3.5 py-1.5 text-xs">
                Add Batch
              </button>
            </div>
          </form>

          <div className="divide-y divide-border-subtle rounded-xl border border-border-subtle">
            {batches.map((b) => (
              <div key={b.id} className="space-y-2 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <strong className="text-ink">{b.name}</strong>
                    <div className="text-[11px] text-ink-muted">
                      {b.start_date} → {b.end_date || "Ongoing"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="btn-secondary px-2 py-1 text-[11px]"
                      onClick={() => {
                        if (editingBatchId === b.id) {
                          setEditingBatchId(null);
                        } else {
                          setEditingBatchId(b.id);
                          setEditBatchStart(b.start_date);
                          setEditBatchEnd(b.end_date || "");
                        }
                      }}
                    >
                      {editingBatchId === b.id ? "Close" : "Edit dates"}
                    </button>
                    {b.is_current ? (
                      <StatusBadge label="Current" variant="active" />
                    ) : (
                      <button
                        type="button"
                        className="btn-secondary px-2 py-1 text-[11px]"
                        onClick={() =>
                          confirm({
                            title: `Set "${b.name}" as Current Batch?`,
                            description: "Updates default workspace scope across InternTrack.",
                            confirmLabel: "Set Current",
                            successMessage: `${b.name} set as current.`,
                            onConfirm: async () => {
                              await api.patch(`/people/batches/${b.id}`, { is_current: true });
                              await refreshBatches();
                            },
                          })
                        }
                      >
                        Set Current
                      </button>
                    )}
                  </div>
                </div>
                {editingBatchId === b.id && (
                  <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border-subtle bg-surface-subtle p-2">
                    <label className="text-[11px]">
                      <span className="block font-medium text-ink-muted">Start Date</span>
                      <input
                        type="date"
                        className="field-input mt-0.5 py-1 text-xs"
                        value={editBatchStart}
                        onChange={(e) => setEditBatchStart(e.target.value)}
                      />
                    </label>
                    <label className="text-[11px]">
                      <span className="block font-medium text-ink-muted">End Date</span>
                      <input
                        type="date"
                        className="field-input mt-0.5 py-1 text-xs"
                        value={editBatchEnd}
                        onChange={(e) => setEditBatchEnd(e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn-primary-gradient px-3 py-1 text-xs"
                      onClick={() =>
                        confirm({
                          title: `Update dates for "${b.name}"?`,
                          description: `Sets ${editBatchStart} → ${editBatchEnd || "Ongoing"}.`,
                          confirmLabel: "Update dates",
                          successMessage: `Updated ${b.name} dates.`,
                          onConfirm: async () => {
                            await api.patch(`/people/batches/${b.id}`, {
                              start_date: editBatchStart,
                              end_date: editBatchEnd || null,
                            });
                            setEditingBatchId(null);
                            await refreshBatches();
                          },
                        })
                      }
                    >
                      Save
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </Modal>

      <InternDetailModal
        internId={selectedInternId}
        initialTab={searchParams.get("tab")}
        onTabChange={(nextTab) => {
          if (selectedInternId === null) return;
          const next = new URLSearchParams(searchParams);
          next.set("tab", nextTab);
          if (!routeParamId) next.set("open", String(selectedInternId));
          setSearchParams(next, { replace: true });
        }}
        onClose={() => {
          setSelectedInternId(null);
          if (routeParamId) {
            navigate("/interns", { replace: true });
            return;
          }
          if (searchParams.has("open") || searchParams.has("tab")) {
            const next = new URLSearchParams(searchParams);
            next.delete("open");
            next.delete("tab");
            setSearchParams(next, { replace: true });
          }
        }}
        onUpdated={refreshAll}
      />

      <MentorAllocationModal
        open={allocationModalOpen}
        onClose={() => setAllocationModalOpen(false)}
        onUpdated={refreshAll}
      />

      <Modal
        open={exitedOpen}
        onClose={() => setExitedOpen(false)}
        title="Exited Interns"
        subtitle="Resigned and terminated interns (excluded from active metrics, preserved for history)"
        wide
      >
        {exitedInterns.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-muted">No exited interns in this view.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border-subtle">
            <table className="w-full border-collapse text-xs">
              <thead className="bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                <tr>
                  <th className="px-3 py-2">Intern</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Exit Date</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2 text-right">Scorecard</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle bg-surface">
                {exitedInterns.map((ei) => (
                  <tr key={ei.id} className="hover:bg-surface-hover">
                    <td className="px-3 py-2 font-semibold text-ink">{ei.name}</td>
                    <td className="px-3 py-2">
                      <StatusBadge
                        label={formatInternStatusLabel(ei.status)}
                        variant={internStatusVariant(ei.status)}
                        showIcon
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-ink-muted">
                      {ei.exit_date || "—"}
                    </td>
                    <td className="px-3 py-2 text-ink">{ei.exit_note || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <button
                        type="button"
                        className="btn-soft px-2.5 py-1 text-xs"
                        onClick={() => {
                          setExitedOpen(false);
                          navigate(`/interns/${ei.id}?tab=scoring`, {
                            state: { backgroundLocation: location },
                          });
                        }}
                      >
                        View scorecard
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
}
