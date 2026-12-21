import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  PauseCircle,
  PlayCircle,
  UserMinus,
  XCircle,
} from "lucide-react";

export type BadgeVariant =
  | "active"
  | "upcoming"
  | "completed"
  | "on_hold"
  | "resigned"
  | "terminated"
  | "danger"
  | "success"
  | "warning"
  | "info"
  | "neutral"
  | "cyan";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  active: "bg-success-soft text-success-ink border-success-border",
  success: "bg-success-soft text-success-ink border-success-border",
  upcoming: "bg-ice text-sapphire border-ice-border",
  info: "bg-ice text-steel border-ice-border",
  cyan: "bg-ice text-sapphire border-ice-border",
  completed: "bg-ice text-ink border-ice-border",
  neutral: "bg-ice text-slate-ink border-ice-border",
  on_hold: "bg-amber-soft text-amber-ink border-amber-border",
  warning: "bg-amber-soft text-amber-ink border-amber-border",
  resigned: "bg-danger-soft text-danger-ink border-danger-border",
  terminated: "bg-danger-soft text-danger-ink border-danger-border",
  danger: "bg-danger-soft text-danger-ink border-danger-border",
};

function iconForVariant(variant: BadgeVariant) {
  switch (variant) {
    case "active":
      return PlayCircle;
    case "upcoming":
    case "info":
    case "cyan":
      return Clock;
    case "on_hold":
      return PauseCircle;
    case "completed":
    case "success":
    case "neutral":
      return CheckCircle2;
    case "resigned":
      return UserMinus;
    case "terminated":
      return Ban;
    case "warning":
      return AlertTriangle;
    case "danger":
      return XCircle;
  }
}

export function StatusBadge({
  label,
  variant = "neutral",
  showIcon = true,
  icon,
}: {
  label: string;
  variant?: BadgeVariant;
  showIcon?: boolean;
  icon?: React.ReactNode;
}) {
  const Icon = iconForVariant(variant);
  return (
    <span
      className={`inline-flex h-chip items-center justify-start gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold leading-none whitespace-nowrap ${VARIANT_CLASSES[variant]}`}
    >
      {showIcon && (
        <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
          {icon ?? <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />}
        </span>
      )}
      <span>{label}</span>
    </span>
  );
}

export function formatInternStatusLabel(status: string): string {
  switch (status.toLowerCase()) {
    case "selected":
    case "upcoming":
      return "Upcoming";
    case "active":
      return "Active";
    case "on_hold":
      return "On hold";
    case "completed":
      return "Completed";
    case "resigned":
    case "withdrawn":
      return "Resigned";
    case "terminated":
      return "Terminated";
    default:
      return status;
  }
}

export function internStatusVariant(status: string): BadgeVariant {
  switch (status.toLowerCase()) {
    case "active":
      return "active";
    case "selected":
    case "upcoming":
      return "upcoming";
    case "on_hold":
      return "on_hold";
    case "completed":
      return "completed";
    case "resigned":
    case "withdrawn":
      return "resigned";
    case "terminated":
      return "terminated";
    default:
      return "neutral";
  }
}

export function formatRoleLabel(role: string): string {
  switch (role) {
    case "head":
      return "Intern Head";
    case "manager":
      return "Manager";
    case "mentor":
      return "Mentor";
    default:
      return role;
  }
}

export const ALLOCATED_DEPARTMENTS = [
  "Data Engineering",
  "Power BI",
  "Data Science",
] as const;

export function roleFitBadgeClasses(role: string): string {
  const norm = role.trim().toLowerCase();
  if (norm.includes("power")) {
    return "bg-role-pbi-soft text-role-pbi-ink border-role-pbi-border";
  }
  if (norm.includes("science") || norm.includes("scientist")) {
    return "bg-role-ds-soft text-role-ds-ink border-role-ds-border";
  }
  if (norm.includes("engineer") || norm === "de") {
    return "bg-role-de-soft text-role-de-ink border-role-de-border";
  }
  return "bg-ice text-ink border-ice-border";
}

export function RoleFitBadge({ role }: { role: string | null | undefined }) {
  if (!role) {
    return <span className="text-ink-muted">—</span>;
  }
  return (
    <span
      className={`inline-flex h-chip items-center rounded-full border px-2.5 text-[11px] font-semibold leading-none whitespace-nowrap ${roleFitBadgeClasses(
        role
      )}`}
    >
      <span>{role}</span>
    </span>
  );
}
