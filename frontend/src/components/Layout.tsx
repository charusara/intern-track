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
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { AiAssistantDrawer } from "../features/assistant/AiAssistantDrawer";
import { NotificationPopover } from "../features/notifications/NotificationPopover";
import { api } from "../lib/api";
import { isHeadOrManager, useAuth } from "../lib/auth";
import { useBatch } from "../lib/batch";
import type { AppNotification, UserRole } from "../lib/types";
import { Select } from "./Select";
import { Avatar, Button } from "./ui";
import { StatusBadge, formatRoleLabel } from "./StatusBadge";

const ACCESS_RULES: Record<
  UserRole,
  { summary: string; bullets: string[] }
> = {
  head: {
    summary: "Intern Head: full access",
    bullets: [
      "Manage staff users, batches, interns & mentor slots",
      "View and edit all scores, scorecard & attendance",
      "Manage Learning plan, workbook & use cases",
    ],
  },
  manager: {
    summary: "Manager: full cohort access",
    bullets: [
      "Manage staff users, batches, interns & mentor slots",
      "View and edit all scores, scorecard & attendance",
      "Manage Learning plan, workbook & use cases",
    ],
  },
  mentor: {
    summary: "Mentor: assigned interns only",
    bullets: [
      "View assigned interns and their attendance",
      "Score only your slot's owned subjects (0–5)",
      "No access to Scorecard, Learning, or Users",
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

  const perms = ACCESS_RULES[role] ?? ACCESS_RULES.mentor;

  const batchOptions = [
    { value: "", label: "All batches" },
    ...batches.map((b) => ({
      value: String(b.id),
      label: b.is_current ? `${b.name} (Current)` : b.name,
    })),
  ];

  const sidebarContent = (
    <div
      className="flex h-full flex-col px-3.5 py-4 text-sidebar-light"
      style={{ backgroundImage: "var(--gradient-brand)" }}
    >
      <div className="mb-4 flex shrink-0 items-center justify-between border-b border-white/10 px-2 pb-3.5">
        <div className="flex items-center gap-2.5">
          <span
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/20 text-xs font-bold text-white shadow-sm"
            style={{ backgroundImage: "var(--gradient-brand)" }}
          >
            IT
          </span>
          <div>
            <div className="text-base font-semibold tracking-tight text-white">InternTrack</div>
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

      <nav className="scroll-thin flex-1 space-y-1 overflow-y-auto pr-0.5" aria-label="Main navigation">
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
                  `flex items-center gap-2.5 rounded-lg border-l-[3px] px-3 py-2 text-sm transition duration-150 ${
                    isActive
                      ? "border-champagne bg-white/10 font-semibold text-white"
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

      <div className="mt-4 shrink-0 border-t border-white/10 pt-3 text-xs">
        <button
          type="button"
          onClick={logout}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-sidebar-light transition hover:bg-white/15 hover:text-white"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
        <div className="mt-2 text-center text-[10px] text-sidebar-muted/75">
          InternTrack v1.1.1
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
          className="fixed inset-0 z-50 flex bg-midnight/50 backdrop-blur-[1px] lg:hidden"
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
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink hover:border-sapphire hover:bg-ice hover:text-sapphire lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 lg:hidden">
              <span
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-bold text-white"
                style={{ backgroundImage: "var(--gradient-brand)" }}
              >
                IT
              </span>
              <span className="hidden text-sm font-semibold text-ink min-[440px]:inline">InternTrack</span>
            </div>

            {batches.length > 0 && (
              <div className="w-40 sm:w-56">
                <Select
                  ariaLabel="Batch scope"
                  value={selectedBatchId !== null ? String(selectedBatchId) : ""}
                  options={batchOptions}
                  placeholder="Select batch"
                  onChange={(v) => setSelectedBatchId(v ? Number(v) : null)}
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" size="md" onClick={() => setAiOpen(true)}>
              <Sparkles className="h-4 w-4 text-steel" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">AI Assistant</span>
            </Button>

            <button
              type="button"
              className="relative inline-flex h-control-md w-control-md items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink transition hover:border-sapphire hover:bg-ice hover:text-sapphire"
              aria-label="Notifications and Audit"
              title="Notifications"
              onClick={() => setNotifOpen((prev) => !prev)}
            >
              <Bell className="h-4 w-4" strokeWidth={1.75} />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-sapphire px-1 text-[10px] font-bold leading-none text-white tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {/* Topbar User & "My access" Menu (signed-in role shown ONCE here) */}
            <div className="relative" ref={accessRef}>
              <button
                type="button"
                onClick={() => setAccessOpen((prev) => !prev)}
                aria-expanded={accessOpen}
                aria-label="My access"
                className="inline-flex h-control-md items-center gap-2 rounded-lg border border-border-subtle bg-surface px-1.5 text-xs transition hover:border-sapphire hover:bg-ice/60"
              >
                <Avatar name={user?.name} email={user?.email} size="sm" />
                <span className="hidden max-w-28 truncate font-medium text-ink md:inline">
                  {user?.name || user?.email}
                </span>
                <StatusBadge
                  label={formatRoleLabel(role)}
                  variant={adminAccess ? "upcoming" : "info"}
                  showIcon={false}
                />
                <ChevronDown className="h-4 w-4 text-ink-muted" strokeWidth={1.75} />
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
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-sapphire">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                      <span>{perms.summary}</span>
                    </div>

                    <ul className="space-y-1">
                      {perms.bullets.map((item) => (
                        <li key={item} className="flex items-start gap-1.5 text-ink-muted">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-steel" />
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
                        className="btn-secondary !h-control-sm !px-3"
                      >
                        <UserCog className="h-4 w-4" strokeWidth={1.75} />
                        Manage Users
                      </Link>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={logout}
                      className="btn-danger !h-control-sm !px-3"
                    >
                      <LogOut className="h-4 w-4" strokeWidth={1.75} />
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

        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <div className="mx-auto w-full max-w-screen-2xl">
            <Outlet context={{ openAiAssistant: () => setAiOpen(true) }} />
          </div>
        </main>
      </div>

      <AiAssistantDrawer open={aiOpen} onClose={() => setAiOpen(false)} />
    </div>
  );
}
