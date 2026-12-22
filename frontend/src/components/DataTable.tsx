import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  Inbox,
  Search,
  X,
} from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Select, type SelectOption } from "./Select";

export interface Column<T> {
  key: string;
  header: string;
  sortKey?: string;
  sortValue?: (row: T) => string | number | null | undefined;
  filterOptions?: SelectOption[];
  filterValue?: string;
  onFilterChange?: (val: string) => void;
  filterMatch?: (row: T, val: string) => boolean;
  headerClassName?: string;
  cellClassName?: string;
  align?: "left" | "center" | "right";
  render: (row: T) => React.ReactNode;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  rowClassName,
  emptyMessage = "No records found.",
  loading = false,
  compact = false,
  sortBy: controlledSortBy,
  sortDir: controlledSortDir,
  onSort,
  searchable = false,
  searchValue: controlledSearch,
  onSearchChange,
  searchPlaceholder = "Search...",
  getSearchText,
  page: controlledPage,
  pages: controlledPages,
  total: controlledTotal,
  pageSize: controlledPageSize,
  pageSizeOptions = [10, 15, 25, 50],
  onPageChange,
  onPageSizeChange,
  clientPagination = false,
  urlPrefix,
  stickyHeader = true,
  maxHeightClass,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  compact?: boolean;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string;
  emptyMessage?: string;
  loading?: boolean;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  onSort?: (key: string) => void;
  searchable?: boolean;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  getSearchText?: (row: T) => string;
  page?: number;
  pages?: number;
  total?: number;
  pageSize?: number;
  pageSizeOptions?: number[];
  onPageChange?: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  clientPagination?: boolean;
  urlPrefix?: string;
  stickyHeader?: boolean;
  maxHeightClass?: string;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const paramKey = (suffix: string) => (urlPrefix ? `${urlPrefix}_${suffix}` : suffix);

  const [internalSortBy, setInternalSortBy] = useState<string>(() =>
    urlPrefix ? searchParams.get(paramKey("sort")) || "" : ""
  );
  const [internalSortDir, setInternalSortDir] = useState<"asc" | "desc">(() => {
    if (urlPrefix) {
      const d = searchParams.get(paramKey("dir"));
      if (d === "desc" || d === "asc") return d;
    }
    return "asc";
  });
  const [internalSearch, setInternalSearch] = useState<string>(() =>
    urlPrefix ? searchParams.get(paramKey("q")) || "" : ""
  );
  const [internalFilters, setInternalFilters] = useState<Record<string, string>>(() => {
    if (!urlPrefix) return {};
    const initial: Record<string, string> = {};
    for (const col of columns) {
      const val = searchParams.get(paramKey(`f_${col.key}`));
      if (val) initial[col.key] = val;
    }
    return initial;
  });
  const [internalPage, setInternalPage] = useState<number>(() => {
    if (urlPrefix) {
      const p = Number(searchParams.get(paramKey("page")) || "1");
      if (Number.isFinite(p) && p >= 1) return p;
    }
    return 1;
  });
  const [internalPageSize, setInternalPageSize] = useState<number>(() => {
    if (urlPrefix) {
      const s = Number(searchParams.get(paramKey("size")) || "15");
      if (Number.isFinite(s) && s > 0) return s;
    }
    return controlledPageSize ?? 15;
  });

  const [openFilterCol, setOpenFilterCol] = useState<string | null>(null);
  const filterPopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openFilterCol) return;
    function close(e: MouseEvent) {
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(e.target as Node)) {
        setOpenFilterCol(null);
      }
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [openFilterCol]);

  const activeSortBy = controlledSortBy !== undefined ? controlledSortBy : internalSortBy;
  const activeSortDir = controlledSortDir !== undefined ? controlledSortDir : internalSortDir;
  const activeSearch = controlledSearch !== undefined ? controlledSearch : internalSearch;
  const activePageSize = controlledPageSize ?? internalPageSize;

  function updateUrlParam(updates: Record<string, string | null>) {
    if (!urlPrefix) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(updates)) {
          const fullKey = paramKey(k);
          if (!v) next.delete(fullKey);
          else next.set(fullKey, v);
        }
        return next;
      },
      { replace: true }
    );
  }

  function handleSortClick(key: string) {
    if (onSort) {
      onSort(key);
      return;
    }
    const nextDir: "asc" | "desc" =
      internalSortBy === key ? (internalSortDir === "asc" ? "desc" : "asc") : "asc";
    setInternalSortBy(key);
    setInternalSortDir(nextDir);
    updateUrlParam({ sort: key, dir: nextDir });
  }

  function handleSearchUpdate(val: string) {
    if (onSearchChange) {
      onSearchChange(val);
    } else {
      setInternalSearch(val);
      setInternalPage(1);
    }
    updateUrlParam({ q: val || null, page: "1" });
  }

  const processedRows = useMemo(() => {
    let list = [...rows];

    // Client-side global search when uncontrolled
    if (searchable && !onSearchChange && activeSearch.trim()) {
      const q = activeSearch.trim().toLowerCase();
      list = list.filter((row) => {
        if (getSearchText) return getSearchText(row).toLowerCase().includes(q);
        return JSON.stringify(row).toLowerCase().includes(q);
      });
    }

    // Client-side column filters when uncontrolled
    for (const col of columns) {
      const fVal = col.filterValue !== undefined ? col.filterValue : internalFilters[col.key] || "";
      if (fVal && col.filterMatch) {
        list = list.filter((row) => col.filterMatch!(row, fVal));
      }
    }

    // Client-side sorting when uncontrolled
    if (!onSort && activeSortBy) {
      const sortCol = columns.find((c) => (c.sortKey || c.key) === activeSortBy);
      if (sortCol?.sortValue) {
        list.sort((a, b) => {
          const va = sortCol.sortValue!(a);
          const vb = sortCol.sortValue!(b);
          if (va === null || va === undefined) return 1;
          if (vb === null || vb === undefined) return -1;
          if (typeof va === "number" && typeof vb === "number") {
            return activeSortDir === "asc" ? va - vb : vb - va;
          }
          const cmp = String(va).localeCompare(String(vb), undefined, { numeric: true });
          return activeSortDir === "asc" ? cmp : -cmp;
        });
      }
    }

    return list;
  }, [
    rows,
    searchable,
    onSearchChange,
    activeSearch,
    getSearchText,
    columns,
    internalFilters,
    onSort,
    activeSortBy,
    activeSortDir,
  ]);

  const isServerPaginated =
    controlledPage !== undefined && controlledPages !== undefined && onPageChange !== undefined;
  const totalCount = isServerPaginated ? controlledTotal ?? rows.length : processedRows.length;
  const effectivePages = isServerPaginated
    ? Math.max(1, controlledPages!)
    : clientPagination
    ? Math.max(1, Math.ceil(processedRows.length / activePageSize))
    : 1;
  const effectivePage = isServerPaginated
    ? controlledPage!
    : Math.min(internalPage, effectivePages);

  const visibleRows = useMemo(() => {
    if (isServerPaginated || !clientPagination) return processedRows;
    const start = (effectivePage - 1) * activePageSize;
    return processedRows.slice(start, start + activePageSize);
  }, [isServerPaginated, clientPagination, processedRows, effectivePage, activePageSize]);

  const showTopToolbar = searchable || Boolean(onPageSizeChange) || clientPagination;

  return (
    <div className="space-y-2.5">
      {showTopToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {searchable ? (
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                value={activeSearch}
                onChange={(e) => handleSearchUpdate(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="field-input field-input-search-clear"
              />
              {activeSearch && (
                <button
                  type="button"
                  onClick={() => handleSearchUpdate("")}
                  aria-label="Clear search"
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : (
            <div />
          )}

          {(onPageSizeChange || clientPagination) && (
            <div className="flex items-center gap-2 text-xs text-ink-muted">
              <span className="whitespace-nowrap">Rows</span>
              <div className="w-20">
                <Select
                  ariaLabel="Rows per page"
                  searchable={false}
                  compact
                  value={String(activePageSize)}
                  onChange={(val) => {
                    const nextSize = Number(val);
                    if (onPageSizeChange) {
                      onPageSizeChange(nextSize);
                    } else {
                      setInternalPageSize(nextSize);
                      setInternalPage(1);
                    }
                    updateUrlParam({ size: String(nextSize), page: "1" });
                  }}
                  options={pageSizeOptions.map((n) => ({ value: String(n), label: String(n) }))}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="overflow-hidden rounded-lg border border-border-subtle bg-surface">
          <div className="bg-table-head px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-table-head-ink">
            Loading...
          </div>
          <div className="divide-y divide-border-subtle p-3 space-y-2.5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="h-8 animate-pulse rounded bg-surface-subtle" />
            ))}
          </div>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-border-subtle bg-surface-subtle px-4 py-8 text-center">
          <Inbox className="mb-2 h-6 w-6 text-ink-muted" />
          <p className="text-xs font-medium text-ink-muted">{emptyMessage}</p>
        </div>
      ) : (
        <div
          className={`scroll-thin w-full overflow-x-auto rounded-xl border border-border-subtle bg-surface shadow-card ${
            maxHeightClass ? `${maxHeightClass} overflow-y-auto` : ""
          }`}
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead className={stickyHeader ? "sticky top-0 z-10" : ""}>
              <tr className="border-b border-border-subtle bg-table-head">
                {columns.map((col) => {
                  const sortKey = col.sortKey || (col.sortValue ? col.key : undefined);
                  const isSortable = Boolean(sortKey && (onSort || col.sortValue));
                  const activeSort = sortKey && activeSortBy === sortKey;
                  const currentFilter =
                    col.filterValue !== undefined
                      ? col.filterValue
                      : internalFilters[col.key] || "";
                  const hasFilter = Boolean(col.filterOptions && col.filterOptions.length > 0);

                  const align = col.align || "left";
                  const alignText =
                    align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left";
                  const alignFlex =
                    align === "right"
                      ? "justify-end"
                      : align === "center"
                      ? "justify-center"
                      : "justify-start";

                  return (
                    <th
                      key={col.key}
                      className={`relative h-table-head whitespace-nowrap px-3 py-0 align-middle text-[11px] font-bold uppercase tracking-wider text-table-head-ink ${alignText} ${
                        col.headerClassName || ""
                      }`}
                    >
                      <div className={`inline-flex w-full items-center gap-1.5 ${alignFlex}`}>
                        {isSortable ? (
                          <button
                            type="button"
                            onClick={() => handleSortClick(sortKey!)}
                            className="inline-flex items-center gap-1 rounded px-0.5 text-left font-bold uppercase tracking-wider text-table-head-ink transition hover:text-primary"
                          >
                            <span>{col.header}</span>
                            {activeSort ? (
                              activeSortDir === "asc" ? (
                                <ArrowUp className="h-3.5 w-3.5 text-primary" />
                              ) : (
                                <ArrowDown className="h-3.5 w-3.5 text-primary" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3 w-3 opacity-45" />
                            )}
                          </button>
                        ) : (
                          <span>{col.header}</span>
                        )}

                        {hasFilter && (
                          <div className="relative">
                            <button
                              type="button"
                              aria-label={`Filter ${col.header}`}
                              title={`Filter ${col.header}`}
                              onClick={() =>
                                setOpenFilterCol((prev) => (prev === col.key ? null : col.key))
                              }
                              className={`inline-flex h-5 w-5 items-center justify-center rounded transition ${
                                currentFilter
                                  ? "bg-primary text-white"
                                  : "text-table-head-ink/70 hover:bg-primary/15 hover:text-primary-pressed"
                              }`}
                            >
                              <Filter className="h-3 w-3" />
                            </button>
                            {openFilterCol === col.key && (
                              <div
                                ref={filterPopoverRef}
                                className="absolute left-0 top-full z-30 mt-1 w-48 rounded-lg border border-border-strong bg-surface p-2 text-left normal-case tracking-normal shadow-modal"
                              >
                                <Select
                                  ariaLabel={`Filter by ${col.header}`}
                                  compact
                                  value={currentFilter}
                                  onChange={(val) => {
                                    if (col.onFilterChange) {
                                      col.onFilterChange(val);
                                    } else {
                                      setInternalFilters((prev) => ({ ...prev, [col.key]: val }));
                                      setInternalPage(1);
                                    }
                                    updateUrlParam({ [`f_${col.key}`]: val || null, page: "1" });
                                    setOpenFilterCol(null);
                                  }}
                                  options={[
                                    { value: "", label: `All ${col.header}` },
                                    ...col.filterOptions!,
                                  ]}
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {visibleRows.map((row, idx) => (
                <tr
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`${compact ? "h-row-compact" : "h-row"} ${
                    idx % 2 === 1 ? "bg-surface-subtle/50" : "bg-surface"
                  } ${
                    onRowClick ? "cursor-pointer hover:bg-primary-soft/45" : "hover:bg-surface-hover"
                  } transition-colors ${rowClassName ? rowClassName(row) : ""}`}
                >
                  {columns.map((col) => {
                    const alignText =
                      col.align === "right"
                        ? "text-right"
                        : col.align === "center"
                        ? "text-center"
                        : "text-left";
                    return (
                      <td
                        key={col.key}
                        className={`px-3 py-0 align-middle text-sm text-ink ${alignText} ${
                          col.cellClassName || ""
                        }`}
                      >
                        {col.render(row)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(isServerPaginated || (clientPagination && effectivePages > 1)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-ink-muted">
          <span>
            Page <strong className="text-ink">{effectivePage}</strong> of{" "}
            <strong className="text-ink">{effectivePages}</strong> ({totalCount} records)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="btn-secondary !h-control-sm !px-2.5"
              disabled={effectivePage <= 1}
              onClick={() => {
                const next = effectivePage - 1;
                if (onPageChange) onPageChange(next);
                else setInternalPage(next);
                updateUrlParam({ page: String(next) });
              }}
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </button>
            <button
              type="button"
              className="btn-secondary !h-control-sm !px-2.5"
              disabled={effectivePage >= effectivePages}
              onClick={() => {
                const next = effectivePage + 1;
                if (onPageChange) onPageChange(next);
                else setInternalPage(next);
                updateUrlParam({ page: String(next) });
              }}
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
