import { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const variants = {
  default: "bg-slate-100 text-slate-700",
  primary: "bg-primary/10 text-primary",
  success: "bg-emerald-50 text-emerald-700",
  warning: "bg-amber-50 text-amber-700",
  danger: "bg-rose-50 text-rose-700",
  info: "bg-sky-50 text-sky-700",
  muted: "bg-slate-50 text-slate-500 border border-slate-200",
} as const;

export type BadgeVariant = keyof typeof variants;

export function Badge({
  className,
  variant = "default",
  ...props
}: HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        variants[variant],
        className
      )}
      {...props}
    />
  );
}

export function statusBadgeVariant(status?: string | null): BadgeVariant {
  const s = (status || "").toUpperCase();
  if (["PRESENT", "APPROVED", "ACTIVE", "SELECTED", "HIRED", "COMPLETED", "FINAL", "SHARED"].includes(s)) {
    return "success";
  }
  if (
    ["PENDING", "LATE", "HALF_DAY", "SHORT_LEAVE", "SCREENING", "SHORTLISTED", "INTERVIEW_SCHEDULED"].includes(
      s
    )
  ) {
    return "warning";
  }
  if (["ABSENT", "REJECTED", "CANCELLED", "TERMINATED", "INACTIVE", "RESIGNED"].includes(s)) {
    return "danger";
  }
  if (["ON_LEAVE", "HOLIDAY", "WEEKLY_OFF", "RESUME_RECEIVED", "INTERVIEW_COMPLETED"].includes(s)) {
    return "info";
  }
  return "default";
}

export function formatStatusLabel(status?: string | null) {
  if (!status) return "—";
  const key = status.toUpperCase();
  if (key === "HOLIDAY") return "Public Holiday";
  if (key === "WORK_FROM_HOME") return "Work From Home";
  if (key === "WEEKLY_OFF") return "Week Off";
  if (key === "SHORT_LEAVE") return "Short Leave";
  return status
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
