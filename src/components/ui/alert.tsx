import { HTMLAttributes } from "react";
import { AlertCircle, CheckCircle2, Info, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const variants = {
  info: {
    wrap: "border-sky-200 bg-sky-50 text-sky-900",
    icon: Info,
  },
  success: {
    wrap: "border-emerald-200 bg-emerald-50 text-emerald-900",
    icon: CheckCircle2,
  },
  warning: {
    wrap: "border-amber-200 bg-amber-50 text-amber-900",
    icon: AlertCircle,
  },
  error: {
    wrap: "border-rose-200 bg-rose-50 text-rose-900",
    icon: XCircle,
  },
} as const;

export function Alert({
  className,
  variant = "info",
  title,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  variant?: keyof typeof variants;
  title?: string;
}) {
  const cfg = variants[variant];
  const Icon = cfg.icon;
  return (
    <div
      className={cn(
        "flex gap-3 rounded-xl border px-4 py-3 text-sm",
        cfg.wrap,
        className
      )}
      {...props}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 opacity-80" />
      <div className="min-w-0">
        {title ? <p className="font-medium">{title}</p> : null}
        {children ? <div className={cn(title && "mt-0.5 opacity-90")}>{children}</div> : null}
      </div>
    </div>
  );
}
