"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { memo, useCallback, type ComponentType } from "react";
import {
  LayoutDashboard,
  Bell,
  Users,
  Clock3,
  CalendarDays,
  UserPlus,
  FileSearch,
  FolderOpen,
  BarChart3,
  Settings,
  X,
  Briefcase,
  Wallet,
  Banknote,
  CircleDollarSign,
  UserRound,
  FilePenLine,
  Activity,
  BookOpen,
  Package,
  MonitorSmartphone,
  Network,
  CalendarRange,
} from "lucide-react";
import { cn, roleLabel } from "@/lib/utils";
import type { SessionUser } from "@/lib/session-options";

type NavItem = {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  roles?: Array<"SUPER_ADMIN" | "HR_MANAGER" | "EMPLOYEE">;
};

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/employees", label: "Employees", icon: Users, roles: ["SUPER_ADMIN", "HR_MANAGER"] },
  {
    href: "/management-team",
    label: "Management Team",
    icon: Network,
    roles: ["SUPER_ADMIN", "HR_MANAGER"],
  },
  {
    href: "/attendance",
    label: "Attendance",
    icon: Clock3,
    roles: ["SUPER_ADMIN", "HR_MANAGER", "EMPLOYEE"],
  },
  {
    href: "/work-diary",
    label: "My Work Diary",
    icon: BookOpen,
    roles: ["SUPER_ADMIN", "HR_MANAGER", "EMPLOYEE"],
  },
  {
    href: "/activity-monitoring",
    label: "Activity Monitoring",
    icon: Activity,
    roles: ["SUPER_ADMIN", "HR_MANAGER"],
  },
  {
    href: "/assets",
    label: "IT Assets",
    icon: Package,
    roles: ["SUPER_ADMIN", "HR_MANAGER"],
  },
  {
    href: "/my-assets",
    label: "My Assigned Assets",
    icon: MonitorSmartphone,
    roles: ["EMPLOYEE", "SUPER_ADMIN", "HR_MANAGER"],
  },
  {
    href: "/leaves",
    label: "Leaves",
    icon: CalendarDays,
    roles: ["SUPER_ADMIN", "HR_MANAGER", "EMPLOYEE"],
  },
  {
    href: "/saturday-schedule",
    label: "Saturday Schedule",
    icon: CalendarRange,
    roles: ["SUPER_ADMIN", "HR_MANAGER"],
  },
  {
    href: "/calendar",
    label: "My Calendar",
    icon: CalendarRange,
    roles: ["SUPER_ADMIN", "HR_MANAGER", "EMPLOYEE"],
  },
  {
    href: "/salaries",
    label: "Salaries",
    icon: Wallet,
    roles: ["SUPER_ADMIN", "HR_MANAGER"],
  },
  {
    href: "/payroll",
    label: "Payroll",
    icon: Banknote,
    roles: ["SUPER_ADMIN", "HR_MANAGER"],
  },
  {
    href: "/my-salary",
    label: "My Salary",
    icon: CircleDollarSign,
    roles: ["EMPLOYEE"],
  },
  {
    href: "/recruitment",
    label: "Recruitment",
    icon: UserPlus,
    roles: ["SUPER_ADMIN", "HR_MANAGER"],
  },
  {
    href: "/resumes",
    label: "Resumes",
    icon: FileSearch,
    roles: ["SUPER_ADMIN", "HR_MANAGER"],
  },
  {
    href: "/document-generator",
    label: "Document Generator",
    icon: FilePenLine,
    roles: ["SUPER_ADMIN", "HR_MANAGER"],
  },
  {
    href: "/my-documents",
    label: "My Documents",
    icon: Briefcase,
    roles: ["EMPLOYEE"],
  },
  {
    href: "/documents",
    label: "Company Documents",
    icon: FolderOpen,
    roles: ["SUPER_ADMIN", "HR_MANAGER", "EMPLOYEE"],
  },
  {
    href: "/reports",
    label: "Reports",
    icon: BarChart3,
    roles: ["SUPER_ADMIN", "HR_MANAGER"],
  },
  { href: "/settings", label: "Settings", icon: Settings, roles: ["SUPER_ADMIN"] },
];

export const Sidebar = memo(function Sidebar({
  user,
  open,
  onClose,
}: {
  user: SessionUser;
  open: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const items = NAV_ITEMS.filter(
    (item) => !item.roles || item.roles.includes(user.role)
  );

  const prefetch = useCallback(
    (href: string) => {
      try {
        router.prefetch(href);
      } catch {
        /* ignore */
      }
      // Warm GET cache so the page paints with data on click.
      void import("@/lib/prefetch-route-data").then((m) => m.prefetchRouteData(href));
    },
    [router]
  );

  return (
    <>
      <div
        className={cn(
          "fixed inset-0 z-40 bg-slate-900/40 transition-opacity lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0"
        )}
        onClick={onClose}
      />
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-72 flex-col bg-[var(--sidebar)] text-[var(--sidebar-foreground)] transition-transform duration-200 lg:static lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex h-16 items-center justify-between gap-2 border-b border-white/10 px-5">
          <Link href="/dashboard" className="flex items-center gap-2.5" onClick={onClose}>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-sm font-bold text-white">
              HR
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight text-white">HR Management</p>
              <p className="text-[11px] text-[var(--sidebar-muted)]">Workforce portal</p>
            </div>
          </Link>
          <button
            type="button"
            className="rounded-lg p-2 text-slate-300 hover:bg-white/10 lg:hidden"
            onClick={onClose}
            aria-label="Close menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {items.map((item) => {
            const active =
              pathname === item.href ||
              (item.href !== "/dashboard" && pathname.startsWith(item.href));
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                onMouseEnter={() => prefetch(item.href)}
                onFocus={() => prefetch(item.href)}
                onClick={onClose}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-[var(--sidebar-active)] text-white"
                    : "text-slate-300 hover:bg-white/5 hover:text-white"
                )}
              >
                <Icon className="h-4 w-4 shrink-0 opacity-90" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="rounded-xl bg-white/5 px-3 py-3">
            <p className="truncate text-sm font-medium text-white">
              {[user.firstName, user.lastName].filter(Boolean).join(" ") || user.email}
            </p>
            <p className="mt-0.5 text-xs text-[var(--sidebar-muted)]">{roleLabel(user.role)}</p>
          </div>
          <Link
            href="/profile"
            onClick={onClose}
            className="mt-2 flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/5 hover:text-white"
          >
            <UserRound className="h-4 w-4" />
            My Profile
          </Link>
        </div>
      </aside>
    </>
  );
});
