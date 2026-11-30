"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { SessionUser } from "@/lib/session-options";
import { Sidebar } from "./sidebar";
import { Header } from "./header";
import { BirthdayPopup } from "@/components/notifications/birthday-popup";

/** High-traffic routes only — avoid idle prefetch storms after login. */
const PREFETCH_BY_ROLE: Record<SessionUser["role"], string[]> = {
  SUPER_ADMIN: [
    "/dashboard",
    "/employees",
    "/management-team",
    "/attendance",
    "/leaves",
    "/payroll",
    "/recruitment",
    "/resumes",
    "/document-generator",
  ],
  HR_MANAGER: [
    "/dashboard",
    "/employees",
    "/management-team",
    "/attendance",
    "/leaves",
    "/payroll",
    "/recruitment",
    "/resumes",
    "/document-generator",
  ],
  EMPLOYEE: [
    "/dashboard",
    "/attendance",
    "/leaves",
    "/my-salary",
    "/my-documents",
    "/my-assets",
    "/profile",
  ],
};

const TITLES: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/employees": "Employees",
  "/management-team": "Management Team",
  "/attendance": "Attendance",
  "/leaves": "Leaves",
  "/recruitment": "Recruitment",
  "/resumes": "Resumes",
  "/documents": "Company Documents",
  "/my-documents": "My Documents",
  "/assets": "IT Assets",
  "/my-assets": "My Assigned Assets",
  "/work-diary": "My Work Diary",
  "/activity-monitoring": "Activity Monitoring",
  "/reports": "Reports",
  "/notifications": "Notifications",
  "/settings": "Settings",
  "/profile": "My Profile",
  "/change-password": "Change Password",
};

function resolveTitle(pathname: string) {
  if (TITLES[pathname]) return TITLES[pathname];
  if (pathname.startsWith("/employees/new")) return "Add Employee";
  if (pathname.match(/^\/employees\/\d+\/edit/)) return "Edit Employee";
  if (pathname.startsWith("/employees/")) return "Employee Profile";
  if (pathname.startsWith("/recruitment/")) return "Candidate Details";
  const match = Object.keys(TITLES).find(
    (key) => key !== "/dashboard" && pathname.startsWith(key)
  );
  return match ? TITLES[match] : "HR Management";
}

export function AppShell({
  user,
  children,
}: {
  user: SessionUser;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const title = useMemo(() => resolveTitle(pathname), [pathname]);

  useEffect(() => {
    const routes = PREFETCH_BY_ROLE[user.role] || PREFETCH_BY_ROLE.EMPLOYEE;
    const idle =
      typeof window !== "undefined" && "requestIdleCallback" in window
        ? window.requestIdleCallback
        : (cb: () => void) => window.setTimeout(cb, 800);
    let cancelled = false;
    let index = 0;
    const id = idle(() => {
      const tick = () => {
        if (cancelled || index >= routes.length) return;
        try {
          const href = routes[index];
          router.prefetch(href);
          void import("@/lib/prefetch-route-data").then((m) => m.prefetchRouteData(href));
        } catch {
          /* ignore */
        }
        index += 1;
        if (index < routes.length) {
          window.setTimeout(tick, 120);
        }
      };
      tick();
    });
    return () => {
      cancelled = true;
      if (typeof window !== "undefined" && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(id as number);
      } else {
        clearTimeout(id as number);
      }
    };
  }, [router, user.role]);

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar user={user} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header title={title} user={user} onMenuClick={() => setSidebarOpen(true)} />
        <main className="flex-1 p-4 sm:p-6">{children}</main>
        <BirthdayPopup />
      </div>
    </div>
  );
}
