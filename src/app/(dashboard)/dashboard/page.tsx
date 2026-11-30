"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Users,
  Clock3,
  CalendarDays,
  UserPlus,
  CheckCircle2,
  LogOut,
  Banknote,
  Package,
} from "lucide-react";
import { fetchJson, peekCachedJson, ApiError } from "@/lib/api-client";
import { DASHBOARD_CACHE_TTL_MS } from "@/lib/client-cache";
import { useSession } from "@/hooks/use-session";
import { formatDate } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const DashboardCharts = dynamic(
  () =>
    import("./dashboard-charts").then((m) => m.DashboardCharts),
  {
    ssr: false,
    loading: () => (
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-80 animate-pulse rounded-2xl bg-slate-100" />
        <div className="h-80 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    ),
  }
);

type Stats = Record<string, number | string | null | undefined> & {
  totalEmployees?: number;
  activeEmployees?: number;
  inactiveEmployees?: number;
  presentToday?: number;
  onLeaveToday?: number;
  pendingLeaves?: number;
  openCandidates?: number;
  myAttendanceStatus?: string;
  checkedIn?: boolean;
  checkedOut?: boolean;
  todayCheckIn?: string | null;
  todayCheckOut?: string | null;
};

type ChartPoint = { label?: string; name?: string; value?: number; count?: number; [key: string]: unknown };
type Charts = {
  attendanceTrend?: ChartPoint[];
  leaveBreakdown?: ChartPoint[];
  departmentHeadcount?: ChartPoint[];
  [key: string]: ChartPoint[] | undefined;
};

export default function DashboardPage() {
  const { user } = useSession();
  const [stats, setStats] = useState<Stats | null>(null);
  const [charts, setCharts] = useState<Charts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const isHr = user?.role === "SUPER_ADMIN" || user?.role === "HR_MANAGER";
  const isEmployee = user?.role === "EMPLOYEE";

  const load = useCallback(async () => {
    const cachedStats = peekCachedJson<Stats>("/api/dashboard/stats");
    const cachedCharts = peekCachedJson<Charts>("/api/dashboard/charts");
    if (cachedStats) {
      setStats(cachedStats);
      if (cachedCharts) setCharts(cachedCharts);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const [s, c] = await Promise.all([
        fetchJson<Stats>("/api/dashboard/stats", {
          cacheTtlMs: DASHBOARD_CACHE_TTL_MS,
        }),
        fetchJson<Charts>("/api/dashboard/charts", {
          cacheTtlMs: DASHBOARD_CACHE_TTL_MS,
        }).catch(() => null),
      ]);
      setStats(s);
      if (c) setCharts(c);
    } catch (err) {
      if (!cachedStats) {
        setError(err instanceof ApiError ? err.message : "Failed to load dashboard");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function punch(action: "check-in" | "check-out") {
    setActionLoading(true);
    setActionMsg(null);
    try {
      await fetchJson(`/api/attendance/${action}`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setActionMsg(action === "check-in" ? "Checked in successfully." : "Checked out successfully.");
      await load();
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : "Action failed");
    } finally {
      setActionLoading(false);
    }
  }

  if (error && !stats) {
    return (
      <Alert variant="error" title="Unable to load dashboard">
        {error}
        <div className="mt-3">
          <Button size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      </Alert>
    );
  }

  if (loading && !stats) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-200" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    );
  }

  const attendanceTrend = (charts?.attendanceTrend || []).map((p) => ({
    name: String(p.label || p.name || ""),
    value: Number(p.value ?? p.count ?? 0),
  }));
  const leaveBreakdown = (charts?.leaveBreakdown || []).map((p) => ({
    name: String(p.label || p.name || ""),
    value: Number(p.value ?? p.count ?? 0),
  }));

  const cards = isHr
    ? [
        { label: "Active employees", value: stats?.activeEmployees ?? stats?.totalEmployees ?? 0, icon: Users, href: "/employees?status=ACTIVE" },
        { label: "Present today", value: stats?.presentToday ?? 0, icon: Clock3, href: "/attendance" },
        { label: "On leave", value: stats?.onLeaveToday ?? 0, icon: CalendarDays, href: "/leaves" },
        { label: "Pending leaves", value: stats?.pendingLeaves ?? 0, icon: CalendarDays, href: "/leaves" },
        { label: "Draft payroll", value: stats?.draftPayrolls ?? 0, icon: Banknote, href: "/payroll" },
        {
          label: "Pending salary payments",
          value: stats?.pendingSalaryPayments ?? 0,
          icon: Banknote,
          href: "/payroll",
        },
        { label: "Open candidates", value: stats?.openCandidates ?? 0, icon: UserPlus, href: "/recruitment" },
        { label: "IT assets", value: stats?.totalAssets ?? 0, icon: Package, href: "/assets" },
        { label: "Assets assigned", value: stats?.assignedAssets ?? 0, icon: Package, href: "/assets" },
      ]
    : [
        {
          label: "Today status",
          value: formatStatusLabel(String(stats?.myAttendanceStatus || "—")),
          icon: Clock3,
          href: "/attendance",
        },
        {
          label: "Pending leave requests",
          value: stats?.pendingLeaves ?? 0,
          icon: CalendarDays,
          href: "/leaves",
        },
        {
          label: "My salary",
          value: "View",
          icon: Banknote,
          href: "/my-salary",
        },
        {
          label: "My assigned assets",
          value: stats?.myAssignedAssets ?? 0,
          icon: Package,
          href: "/my-assets",
        },
      ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            Welcome{user?.firstName ? `, ${user.firstName}` : ""}
          </h2>
          <p className="text-sm text-slate-500">{formatDate(new Date())}</p>
        </div>
        {isHr ? (
          <div className="flex flex-wrap gap-2">
            <Link href="/employees/new">
              <Button variant="secondary">Add employee</Button>
            </Link>
            <Link href="/recruitment">
              <Button variant="secondary">Add candidate</Button>
            </Link>
            <Link href="/leaves">
              <Button variant="secondary">Review leaves</Button>
            </Link>
            <Link href="/payroll">
              <Button>Run payroll</Button>
            </Link>
          </div>
        ) : null}
      </div>

      {actionMsg ? (
        <Alert variant={actionMsg.toLowerCase().includes("fail") || actionMsg.toLowerCase().includes("error") ? "error" : "success"}>
          {actionMsg}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link key={card.label} href={card.href}>
              <Card className="transition-shadow hover:shadow-md">
                <CardContent className="flex items-center gap-4 p-5">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm text-slate-500">{card.label}</p>
                    <p className="text-2xl font-semibold text-slate-900">{card.value}</p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      {isEmployee ? (
        <Card>
          <CardHeader>
            <CardTitle>Today&apos;s attendance</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1 text-sm text-slate-600">
              <p>
                Status:{" "}
                <Badge variant={statusBadgeVariant(String(stats?.myAttendanceStatus))}>
                  {formatStatusLabel(String(stats?.myAttendanceStatus || "Not marked"))}
                </Badge>
              </p>
              <p>Check-in: {stats?.todayCheckIn ? formatDate(stats.todayCheckIn, true) : "—"}</p>
              <p>Check-out: {stats?.todayCheckOut ? formatDate(stats.todayCheckOut, true) : "—"}</p>
            </div>
            <div className="flex gap-2">
              <Button
                loading={actionLoading}
                disabled={!!stats?.checkedIn && !stats?.checkedOut}
                onClick={() => void punch("check-in")}
              >
                <CheckCircle2 className="h-4 w-4" />
                Check in
              </Button>
              <Button
                variant="secondary"
                loading={actionLoading}
                disabled={!stats?.checkedIn || !!stats?.checkedOut}
                onClick={() => void punch("check-out")}
              >
                <LogOut className="h-4 w-4" />
                Check out
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <DashboardCharts
        attendanceTrend={attendanceTrend}
        leaveBreakdown={leaveBreakdown}
      />
    </div>
  );
}
