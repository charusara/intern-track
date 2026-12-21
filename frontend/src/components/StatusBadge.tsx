import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  PauseCircle,
  PlayCircle,
  XCircle,
} from "lucide-react";

export type BadgeVariant =
  | "active"
  | "upcoming"
  | "completed"
  | "on_hold"
  | "danger"
  | "success"
  | "warning"
  | "info"
  | "neutral"
  | "cyan";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  active: "bg-primary-soft text-primary-pressed border-primary-border",
  success: "bg-primary-soft text-primary-pressed border-primary-border",
  upcoming: "bg-secondary-soft text-secondary-ink border-secondary-border",
  info: "bg-secondary-soft text-secondary-ink border-secondary-border",
  cyan: "bg-cyan-soft text-cyan-ink border-cyan-border",
  completed: "bg-slate-soft text-slate-ink border-slate-border",
  neutral: "bg-slate-soft text-slate-ink border-slate-border",
  on_hold: "bg-amber-soft text-amber-ink border-amber-border",
  warning: "bg-amber-soft text-amber-ink border-amber-border",
  danger: "bg-rose-soft text-rose-ink border-rose-border",
};

export function StatusBadge({
  label,
  variant = "neutral",
  showIcon = false,
}: {
  label: string;
  variant?: BadgeVariant;
  showIcon?: boolean;
}) {
  const Icon =
    variant === "active"
      ? PlayCircle
      : variant === "success" || variant === "completed" || variant === "neutral"
      ? CheckCircle2
      : variant === "upcoming" || variant === "info" || variant === "cyan"
      ? Clock
      : variant === "on_hold"
      ? PauseCircle
      : variant === "warning"
      ? AlertTriangle
      : XCircle;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap ${VARIANT_CLASSES[variant]}`}
    >
      {showIcon && <Icon className="h-3 w-3 shrink-0" />}
      {label}
    </span>
  );
}

export function formatInternStatusLabel(status: string): string {
  switch (status) {
    case "selected":
    case "upcoming":
      return "Selected";
    case "active":
    case "on_hold":
      return "Active";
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
  switch (status) {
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
    case "terminated":
      return "danger";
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
