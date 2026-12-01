"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS } from "@/lib/client-cache";
import { useSession } from "@/hooks/use-session";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { PageLoader } from "@/components/ui/spinner";

type CalendarDay = {
  date: string;
  dayOfWeek: number;
  isPublicHoliday: boolean;
  holidayName: string | null;
  isWeeklyOff: boolean;
  isSaturday: boolean;
  isSunday: boolean;
  group: "GROUP_A" | "GROUP_B" | null;
  overridden: boolean;
  status: string;
};

type CalendarPayload = {
  month: number;
  year: number;
  employee?: {
    id: number;
    employeeCode: string;
    name: string;
    group: string | null;
    groupLabel: string;
  };
  days?: CalendarDay[];
  saturdays?: Array<{ date: string; label: string; groupA: string; groupB: string }>;
  anchor?: string;
};

function dayTone(day: CalendarDay) {
  if (day.isPublicHoliday) return "bg-violet-100 text-violet-800 border-violet-200";
  if (day.isSunday) return "bg-slate-200 text-slate-700 border-slate-300";
  if (day.isSaturday && day.isWeeklyOff)
    return "bg-amber-50 text-amber-800 border-amber-200";
  if (day.isSaturday && !day.isWeeklyOff)
    return "bg-emerald-50 text-emerald-800 border-emerald-200";
  if (day.isWeeklyOff) return "bg-slate-100 text-slate-600 border-slate-200";
  return "bg-white text-slate-800 border-slate-200";
}

export default function EmployeeCalendarPage() {
  const { user } = useSession();
  const now = new Date();
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [data, setData] = useState<CalendarPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const years = useMemo(
    () => Array.from({ length: 6 }, (_, i) => String(now.getFullYear() - 1 + i)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        view: "calendar",
        month,
        year,
      });
      const json = await fetchJson<CalendarPayload>(`/api/saturday-schedule?${params}`, {
        cacheTtlMs: LIST_CACHE_TTL_MS,
      });
      setData(json);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load calendar");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [month, year]);

  useEffect(() => {
    void load();
  }, [load]);

  const days = data?.days || [];
  const firstDow = days[0]?.dayOfWeek ?? 0;
  const blanks = Array.from({ length: firstDow }, (_, i) => i);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Employee Calendar</h2>
          <p className="text-sm text-slate-500">
            Your working days, Sundays, alternate Saturdays, and public holidays
            {data?.employee ? ` · ${data.employee.groupLabel}` : ""}.
          </p>
        </div>
        <Button variant="secondary" onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <CardTitle className="text-sm font-medium text-slate-600">
            {data?.employee
              ? `${data.employee.employeeCode} · ${data.employee.name}`
              : user?.email || "Calendar"}
          </CardTitle>
          <div className="grid w-full gap-3 sm:w-auto sm:grid-cols-2">
            <div>
              <Label>Month</Label>
              <Select value={month} onChange={(e) => setMonth(e.target.value)}>
                {[
                  "January",
                  "February",
                  "March",
                  "April",
                  "May",
                  "June",
                  "July",
                  "August",
                  "September",
                  "October",
                  "November",
                  "December",
                ].map((label, idx) => (
                  <option key={label} value={String(idx + 1)}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Year</Label>
              <Select value={year} onChange={(e) => setYear(e.target.value)}>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <PageLoader />
          ) : !days.length ? (
            <div className="flex flex-col items-center gap-2 py-12 text-slate-500">
              <CalendarDays className="h-8 w-8" />
              <p>No calendar data</p>
            </div>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap gap-2 text-xs">
                <Badge variant="muted">Sunday = Holiday</Badge>
                <Badge variant="muted">Group Saturday holiday</Badge>
                <Badge variant="muted">Group Saturday working</Badge>
                <Badge variant="muted">Public holiday</Badge>
                {data?.employee?.group ? (
                  <Badge variant="primary">{data.employee.groupLabel}</Badge>
                ) : (
                  <Badge variant="muted">Unassigned (company Saturday policy)</Badge>
                )}
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-slate-500">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <div key={d} className="py-2">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {blanks.map((b) => (
                  <div key={`b-${b}`} className="min-h-[72px] rounded-lg border border-transparent" />
                ))}
                {days.map((day) => (
                  <div
                    key={day.date}
                    className={`min-h-[72px] rounded-lg border p-2 text-left ${dayTone(day)}`}
                  >
                    <div className="text-sm font-semibold">{Number(day.date.slice(8))}</div>
                    <div className="mt-1 text-[10px] leading-tight">
                      {day.isPublicHoliday
                        ? day.holidayName || "Holiday"
                        : day.isSunday
                          ? "Sunday"
                          : day.isSaturday
                            ? day.isWeeklyOff
                              ? day.overridden
                                ? "Sat holiday*"
                                : "Sat holiday"
                              : day.overridden
                                ? "Sat working*"
                                : "Sat working"
                            : "Working"}
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-slate-500">
                * Manual override. Rotation anchor {data?.anchor || "2026-12-05"} (Group A working).
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {data?.saturdays?.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-slate-600">
              Group rotation this month
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {data.saturdays.map((s) => (
                <div
                  key={s.date}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <span>{s.label}</span>
                  <div className="flex gap-2">
                    <Badge variant={s.groupA === "Working" ? "success" : "muted"}>
                      A: {s.groupA}
                    </Badge>
                    <Badge variant={s.groupB === "Working" ? "success" : "muted"}>
                      B: {s.groupB}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
