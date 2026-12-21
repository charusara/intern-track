import {
  Bell,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Sparkles,
  UserCog,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { AiAssistantDrawer } from "../features/assistant/AiAssistantDrawer";
import { NotificationPopover } from "../features/notifications/NotificationPopover";
import { api } from "../lib/api";
import { isHeadOrManager, useAuth } from "../lib/auth";
import { useBatch } from "../lib/batch";
import type { AppNotification, UserRole } from "../lib/types";
import { StatusBadge, formatRoleLabel } from "./StatusBadge";
import { TealSelect } from "./TealSelect";

const ACCESS_RULES: Record<
  UserRole,
  { can: string[]; cannot: string[] }
> = {
  head: {
    can: [
      "View and edit all interns, batches, and department allocations",
      "Manage users, roles, and mentor allocations",
      "View and edit all scores, scorecard, weights, attendance, leave, and WFH",
      "Manage Learning weekly plan, emails, and use cases",
    ],
    cannot: [],
  },
  manager: {
    can: [
      "View and edit all interns, batches, and department allocations",
      "Manage users, roles, and mentor allocations",
      "View and edit all scores, scorecard, weights, attendance, leave, and WFH",
      "Manage Learning weekly plan, emails, and use cases",
    ],
    cannot: [],
  },
  mentor: {
    can: [
      "View assigned mentees only",
      "Enter scores (1–5) and view only your own submitted scores",
      "View attendance, leave, and WFH for your mentees",
      "Use AI Assistant scoped to your mentees",
    ],
    cannot: [
      "View scores entered by other mentors, rankings, or Scorecard totals",
      "Edit attendance, leave, WFH, users, or batches",
      "Access Learning, emails, or use cases",
    ],
  },
};

export function Layout() {
  const { user, logout } = useAuth();
  const { batches, selectedBatchId, setSelectedBatchId } = useBatch();
  const role: UserRole = (user?.role as UserRole) ?? "mentor";
  const adminAccess = isHeadOrManager(role);

  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const accessRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api
      .get<AppNotification[]>("/dashboard/notifications?unread_only=true")
      .then((items) => setUnreadCount(items.length))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!accessOpen) return;
    function onOutside(e: MouseEvent) {
      if (accessRef.current && !accessRef.current.contains(e.target as Node)) {
        setAccessOpen(false);
      }
    }
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [accessOpen]);

  const navItems = [
    { to: "/", label: "Dashboard", icon: LayoutDashboard, show: true },
    { to: "/interns", label: "Interns", icon: Users, show: true },
    { to: "/attendance", label: "Attendance", icon: CalendarCheck, show: true },
    { to: "/scoring", label: "Scoring", icon: ClipboardCheck, show: true },
    { to: "/learning", label: "Learning", icon: BookOpen, show: adminAccess },
  ];

  const initials = (user?.name || "U")
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const perms = ACCESS_RULES[role] ?? ACCESS_RULES.mentor;

  const batchOptions = [
    { value: "", label: "All batches" },
    ...batches.map((b) => ({
      value: String(b.id),
      label: b.is_current ? `${b.name} (Current)` : b.name,
    })),
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col bg-gradient-to-b from-sidebar-from to-sidebar-to px-3.5 py-4 text-sidebar-light">
      <div className="mb-4 flex shrink-0 items-center justify-between border-b border-white/10 px-2 pb-3.5">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sidebar-accent to-primary text-xs font-bold text-white shadow-sm">
            IT
          </span>
          <div>
            <div className="text-base font-bold tracking-tight text-white">InternTrack</div>
            <div className="text-[11px] text-sidebar-muted">Internship Management</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sidebar-muted hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto pr-0.5" aria-label="Main navigation">
        <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-sidebar-muted/80">
          Workspace
        </div>
        {navItems
          .filter((item) => item.show)
          .map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                onClick={() => setMobileNavOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg border-l-[3px] px-3 py-2 text-sm transition ${
                    isActive
                      ? "border-sidebar-accent bg-sidebar-accent/15 font-semibold text-white"
                      : "border-transparent font-medium text-sidebar-muted hover:bg-white/5 hover:text-white"
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
      </nav>

      <div className="mt-4 shrink-0 border-t border-white/10 pt-3.5 text-xs">
        <div className="mb-2.5 flex items-center gap-2.5">
          <div className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sidebar-accent/20 text-xs font-bold text-sidebar-accent ring-1 ring-sidebar-accent/40">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold text-white">{user?.name}</div>
            <div className="mt-0.5">
              <StatusBadge
                label={formatRoleLabel(role)}
                variant={adminAccess ? "active" : "info"}
              />
            </div>
          </div>
        </div>
        <div className="mb-2.5 truncate text-[11px] text-sidebar-muted">{user?.email}</div>
        <button
          type="button"
          onClick={logout}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-sidebar-light transition hover:bg-white/15 hover:text-white"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
        <div className="mt-2 text-center text-[10px] text-sidebar-muted/70">
          InternTrack v1.1.0
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-page text-ink">
      {/* Fixed/sticky full-height desktop sidebar */}
      <aside className="hidden h-full w-60 shrink-0 lg:block">{sidebarContent}</aside>

      {/* Mobile slide-out drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-ink/50 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside className="h-full w-64 max-w-[85vw]" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main viewport column: sticky topbar + independently scrollable main */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="sticky top-0 z-30 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface px-4 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink hover:border-primary hover:bg-primary-soft hover:text-primary-pressed lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 lg:hidden">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-sidebar-accent to-primary text-xs font-bold text-white">
                IT
              </span>
              <span className="hidden text-sm font-bold text-ink min-[440px]:inline">InternTrack</span>
            </div>

            {batches.length > 0 && (
              <div className="w-44 sm:w-56">
                <TealSelect
                  ariaLabel="Batch scope"
                  compact
                  value={selectedBatchId !== null ? String(selectedBatchId) : ""}
                  options={batchOptions}
                  placeholder="Select batch"
                  onChange={(v) => setSelectedBatchId(v ? Number(v) : null)}
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-soft px-2.5 py-1.5 text-xs"
              onClick={() => setAiOpen(true)}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">AI Assistant</span>
            </button>

            <button
              type="button"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink transition hover:border-primary hover:bg-primary-soft hover:text-primary-pressed"
              aria-label="Notifications and Audit"
              title="Notifications"
              onClick={() => setNotifOpen((prev) => !prev)}
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-white">
                  {unreadCount}
                </span>
              )}
            </button>

            {/* Topbar User & "My access" Menu */}
            <div className="relative" ref={accessRef}>
              <button
                type="button"
                onClick={() => setAccessOpen((prev) => !prev)}
                aria-expanded={accessOpen}
                aria-label="My access"
                className="inline-flex items-center gap-2 rounded-lg border border-border-subtle bg-surface px-2 py-1 text-xs transition hover:border-primary hover:bg-primary-soft/50"
              >
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary-soft text-[11px] font-bold text-primary-pressed">
                  {initials}
                </span>
                <span className="hidden max-w-[110px] truncate font-medium text-ink md:inline">
                  {user?.name}
                </span>
                <StatusBadge
                  label={formatRoleLabel(role)}
                  variant={adminAccess ? "active" : role === "mentor" ? "info" : "cyan"}
                />
                <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
              </button>

              {accessOpen && (
                <div
                  role="dialog"
                  aria-label="My access"
                  className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-24px)] rounded-xl border border-border-subtle bg-surface p-3.5 shadow-modal"
                >
                  <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-border-subtle pb-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-ink">{user?.name}</div>
                      <div className="truncate text-[11px] text-ink-muted">{user?.email}</div>
                    </div>
                    <StatusBadge
                      label={formatRoleLabel(role)}
                      variant={adminAccess ? "active" : role === "mentor" ? "info" : "cyan"}
                    />
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-primary-pressed">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>My access</span>
                    </div>

                    <ul className="space-y-1.5">
                      {perms.can.map((item) => (
                        <li key={item} className="flex items-start gap-1.5 text-ink">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                          <span>{item}</span>
                        </li>
                      ))}
                      {perms.cannot.map((item) => (
                        <li key={item} className="flex items-start gap-1.5 text-ink-muted">
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
                    {adminAccess ? (
                      <Link
                        to="/users"
                        onClick={() => setAccessOpen(false)}
                        className="btn-secondary px-2.5 py-1 text-xs"
                      >
                        <UserCog className="h-3.5 w-3.5" />
                        Manage Users
                      </Link>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={logout}
                      className="btn-danger px-2.5 py-1 text-xs"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <NotificationPopover
            open={notifOpen}
            onClose={() => setNotifOpen(false)}
            onUnreadCountChange={setUnreadCount}
          />
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4 sm:px-6 sm:py-5">
          <div className="mx-auto w-full max-w-[1440px]">
            <Outlet context={{ openAiAssistant: () => setAiOpen(true) }} />
          </div>
        </main>
      </div>

      <AiAssistantDrawer open={aiOpen} onClose={() => setAiOpen(false)} />
    </div>
  );
}
