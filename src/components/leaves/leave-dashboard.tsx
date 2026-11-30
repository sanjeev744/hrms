"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type BalanceRow = {
  leaveType?: { code: string; name: string };
  allocated: number | string;
  used: number | string;
  pending: number | string;
  available: number;
};

type Dashboard = {
  leaveYearKey: string;
  quarter: number;
  policy?: { id: number; name: string; version: string; leaveYearKey: string } | null;
  balances: BalanceRow[];
  monthly: {
    shortLeavesUsed: number;
    shortLeavesAllowance: number;
    halfDayAllowance: number;
    lateRelaxationsUsed: number;
    lateRelaxationAllowance: number;
    lateArrivals: number;
  };
  sandwichPendingReview?: Array<{
    id: number;
    appliedLeaveDays: number | string;
    includedWeeklyOffDays: number | string;
    totalCalculatedDays: number | string;
    leaveRequest?: { leaveType?: { name: string }; startDate: string; endDate: string };
  }>;
};

type AttendanceDay = {
  date: string;
  status: string;
};

function bal(rows: BalanceRow[], code: string) {
  return rows.find((b) => b.leaveType?.code === code);
}

export function LeaveDashboard({
  isHr,
  employeeId,
}: {
  isHr: boolean;
  employeeId?: number | null;
}) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [calendar, setCalendar] = useState<AttendanceDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (isHr && employeeId) params.set("employeeId", String(employeeId));
      const [dash, leaves, attendance] = await Promise.all([
        fetchJson<Dashboard>(`/api/leaves/dashboard?${params}`),
        fetchJson<{ items?: unknown[] }>(`/api/leaves?status=PENDING&pageSize=1${
          isHr && employeeId ? `&employeeId=${employeeId}` : ""
        }`).catch(() => ({ items: [] })),
        fetchJson<{ items?: AttendanceDay[] }>(
          `/api/attendance?view=monthly&month=${new Date().getMonth() + 1}&year=${new Date().getFullYear()}&pageSize=40${
            isHr && employeeId ? `&employeeId=${employeeId}` : ""
          }`
        ).catch(() => ({ items: [] })),
      ]);
      setData(dash);
      setPendingCount(
        (leaves as { pagination?: { total?: number }; items?: unknown[] }).pagination?.total ??
          leaves.items?.length ??
          0
      );
      setCalendar(attendance.items || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load leave dashboard");
    } finally {
      setLoading(false);
    }
  }, [employeeId, isHr]);

  useEffect(() => {
    void load();
  }, [load]);

  const cards = useMemo(() => {
    if (!data) return [];
    const cl = bal(data.balances, "CL");
    const ml = bal(data.balances, "ML");
    const swl = bal(data.balances, "SWL");
    return [
      {
        label: "Casual leave (annual)",
        value: cl ? `${Number(cl.available)} / ${Number(cl.allocated)}` : "—",
        hint: "Remaining / allocated",
      },
      {
        label: "Medical leave",
        value: ml ? String(Number(ml.available)) : "—",
        hint: "Remaining balance",
      },
      {
        label: "Sandwich leave",
        value: swl ? String(Number(swl.available)) : "—",
        hint: "Remaining balance",
      },
      {
        label: "Short leaves (month)",
        value: `${data.monthly.shortLeavesUsed} / ${data.monthly.shortLeavesAllowance}`,
        hint: "Used / allowance",
      },
      {
        label: "Late relaxation",
        value: `${Math.max(
          0,
          data.monthly.lateRelaxationAllowance - data.monthly.lateRelaxationsUsed
        )} left`,
        hint: `${data.monthly.lateArrivals} late arrival(s) this month`,
      },
      {
        label: "Pending requests",
        value: String(pendingCount),
        hint: "Awaiting HR action",
      },
    ];
  }, [data, pendingCount]);

  const statusColor: Record<string, string> = {
    PRESENT: "bg-emerald-100 text-emerald-800",
    LATE: "bg-amber-100 text-amber-900",
    HALF_DAY: "bg-orange-100 text-orange-900",
    ON_LEAVE: "bg-sky-100 text-sky-900",
    ABSENT: "bg-rose-100 text-rose-900",
    SHORT_LEAVE: "bg-violet-100 text-violet-900",
    WORK_FROM_HOME: "bg-indigo-100 text-indigo-900",
    HOLIDAY: "bg-slate-100 text-slate-700",
    WEEKLY_OFF: "bg-slate-50 text-slate-500",
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner /> Loading leave dashboard…
      </div>
    );
  }

  if (error) return <Alert variant="error">{error}</Alert>;
  if (!data) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Leave dashboard</h3>
          <p className="text-sm text-slate-500">
            Leave year {data.leaveYearKey} · Q{data.quarter}
            {data.policy ? ` · ${data.policy.name} v${data.policy.version}` : ""}
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => (
          <Card key={c.label}>
            <CardContent className="p-4">
              <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                {c.label}
              </div>
              <div className="mt-1 text-2xl font-semibold text-slate-900">{c.value}</div>
              <div className="mt-1 text-xs text-slate-500">{c.hint}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Balances by type</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Allocated</TableHead>
                  <TableHead>Used</TableHead>
                  <TableHead>Pending</TableHead>
                  <TableHead>Available</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.balances.map((b, i) => (
                  <TableRow key={i}>
                    <TableCell>{b.leaveType?.name || "—"}</TableCell>
                    <TableCell>{b.allocated}</TableCell>
                    <TableCell>{b.used}</TableCell>
                    <TableCell>{b.pending}</TableCell>
                    <TableCell className="font-medium">{b.available}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">This month · attendance / leave</CardTitle>
          </CardHeader>
          <CardContent>
            {calendar.length === 0 ? (
              <p className="text-sm text-slate-500">No attendance rows for this month yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {calendar.map((d) => (
                  <span
                    key={d.date}
                    className={`rounded-md px-2 py-1 text-xs font-medium ${
                      statusColor[d.status] || "bg-slate-100 text-slate-700"
                    }`}
                    title={d.status}
                  >
                    {formatDate(d.date).slice(0, 6)} · {formatStatusLabel(d.status)}
                  </span>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {data.sandwichPendingReview && data.sandwichPendingReview.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Sandwich leave · pending HR review</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.sandwichPendingReview.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                <div>
                  <div className="font-medium">
                    {s.leaveRequest?.leaveType?.name || "Leave"} ·{" "}
                    {s.leaveRequest ? formatDate(s.leaveRequest.startDate) : "—"} –{" "}
                    {s.leaveRequest ? formatDate(s.leaveRequest.endDate) : "—"}
                  </div>
                  <div className="text-xs text-slate-500">
                    Applied {s.appliedLeaveDays} · Weekly offs {s.includedWeeklyOffDays} · Total{" "}
                    {s.totalCalculatedDays}
                  </div>
                </div>
                <Badge variant={statusBadgeVariant("PENDING")}>Review needed</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
