"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SessionProvider, useSession } from "@/hooks/session-context";
import { AppShell } from "@/components/layout/app-shell";
import type { SessionUser } from "@/lib/session-options";

function ShellSkeleton({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-background">
      <aside
        className="hidden w-72 shrink-0 border-r border-white/10 bg-[var(--sidebar)] lg:block"
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-16 border-b border-slate-200 bg-white/90" />
        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

function DashboardShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading } = useSession();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
      return;
    }
    if (user.mustChangePassword && pathname !== "/change-password") {
      router.replace("/change-password");
    }
  }, [loading, user, router, pathname]);

  // Keep route children mounted so page data can load in parallel with session.
  if ((loading && !user) || !user) {
    return <ShellSkeleton>{children}</ShellSkeleton>;
  }

  if (user.mustChangePassword) {
    return <ShellSkeleton>{null}</ShellSkeleton>;
  }

  return <AppShell user={user}>{children}</AppShell>;
}

export function DashboardLayoutClient({
  initialUser,
  children,
}: {
  initialUser: SessionUser | null;
  children: React.ReactNode;
}) {
  return (
    <SessionProvider initialUser={initialUser}>
      <DashboardShell>{children}</DashboardShell>
    </SessionProvider>
  );
}
