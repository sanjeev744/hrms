"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Camera, Download, Search } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { dateInputValue, formatDate } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageLoader } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type MonitorItem = {
  employee: {
    id: number;
    employeeCode: string;
    name: string;
    email: string;
    department: string | null;
  };
  sessionCount: number;
  activeSession: boolean;
  activeLabel: string;
  idleLabel: string;
  avgActivity: number;
  intervalCount: number;
  screenshotCount: number;
  mouseClicks: number;
  keyboardCount: number;
  startTime: string | null;
  endTime: string | null;
};

type MonitorResponse = {
  date: string;
  items: MonitorItem[];
  totals: { employeesTracked: number; activeNow: number; screenshots: number };
};

type DiaryTimeline = {
  id: number;
  intervalStart: string;
  intervalEnd: string;
  mouseClickCount: number;
  keyboardCount: number;
  activityPercent: number;
  screenshot: { url: string } | null;
};

export default function ActivityMonitoringPage() {
  const today = dateInputValue(new Date());
  const [date, setDate] = useState(today);
  const [q, setQ] = useState("");
  const [data, setData] = useState<MonitorResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<MonitorItem | null>(null);
  const [timeline, setTimeline] = useState<DiaryTimeline[]>([]);
  const [screenshots, setScreenshots] = useState<
    Array<{ id: number; url: string; capturedAt: string }>
  >([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ date });
      if (q.trim()) params.set("q", q.trim());
      const result = await fetchJson<MonitorResponse>(`/api/activity/monitoring?${params}`);
      setData(result);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load monitoring data");
    } finally {
      setLoading(false);
    }
  }, [date, q]);

  useEffect(() => {
    void load();
  }, [load]);

  async function openEmployee(item: MonitorItem) {
    setSelected(item);
    setDetailLoading(true);
    try {
      const diary = await fetchJson<{
        timeline: DiaryTimeline[];
        screenshots: Array<{ id: number; url: string; capturedAt: string }>;
      }>(`/api/activity/diary?date=${date}&employeeId=${item.employee.id}`);
      setTimeline(diary.timeline || []);
      setScreenshots(diary.screenshots || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load employee diary");
    } finally {
      setDetailLoading(false);
    }
  }

  function exportCsv() {
    if (!data?.items.length) return;
    const headers = [
      "Employee Code",
      "Name",
      "Department",
      "Sessions",
      "Active",
      "Idle",
      "Avg Activity %",
      "Intervals",
      "Screenshots",
      "Mouse",
      "Keyboard",
      "Start",
      "End",
    ];
    const rows = data.items.map((i) =>
      [
        i.employee.employeeCode,
        i.employee.name,
        i.employee.department || "",
        i.sessionCount,
        i.activeLabel,
        i.idleLabel,
        i.avgActivity,
        i.intervalCount,
        i.screenshotCount,
        i.mouseClicks,
        i.keyboardCount,
        i.startTime || "",
        i.endTime || "",
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",")
    );
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `activity-monitoring-${date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function timeRange(start: string, end: string) {
    const fmt = (d: Date) =>
      d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
    return `${fmt(new Date(start))}–${fmt(new Date(end))}`;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Employee Activity Monitoring</h2>
          <p className="text-sm text-slate-500">
            HR review of consented work diaries, intervals, and screenshots.
          </p>
        </div>
        <Button variant="secondary" onClick={exportCsv} disabled={!data?.items.length}>
          <Download className="h-4 w-4" />
          Export CSV
        </Button>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <CardTitle className="sr-only">Filters</CardTitle>
          <div className="grid flex-1 gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="mon-date">Date</Label>
              <Input
                id="mon-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="mon-q">Search employee</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  id="mon-q"
                  className="pl-9"
                  placeholder="Name, code, or email"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            </div>
          </div>
          <Button onClick={() => void load()}>Search</Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? <Alert variant="error">{error}</Alert> : null}

          {data ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="text-xs text-slate-500">Employees tracked</div>
                <div className="mt-1 text-xl font-semibold">{data.totals.employeesTracked}</div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="text-xs text-slate-500">Active now</div>
                <div className="mt-1 text-xl font-semibold text-emerald-700">
                  {data.totals.activeNow}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="text-xs text-slate-500">Screenshots</div>
                <div className="mt-1 text-xl font-semibold">{data.totals.screenshots}</div>
              </div>
            </div>
          ) : null}

          {loading ? (
            <PageLoader />
          ) : !data?.items.length ? (
            <EmptyState title="No employees found" description="Adjust search or date filters." />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Active / Idle</TableHead>
                    <TableHead>Activity</TableHead>
                    <TableHead>Intervals</TableHead>
                    <TableHead>Screenshots</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((item) => (
                    <TableRow key={item.employee.id}>
                      <TableCell>
                        <div className="font-medium">{item.employee.name}</div>
                        <div className="text-xs text-slate-500">
                          {item.employee.employeeCode}
                          {item.employee.department ? ` · ${item.employee.department}` : ""}
                        </div>
                      </TableCell>
                      <TableCell>
                        {item.activeSession ? (
                          <Badge variant="success">Tracking</Badge>
                        ) : item.sessionCount > 0 ? (
                          <Badge>Completed</Badge>
                        ) : (
                          <Badge variant="muted">No session</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {item.activeLabel} / {item.idleLabel}
                      </TableCell>
                      <TableCell>{item.avgActivity}%</TableCell>
                      <TableCell>{item.intervalCount}</TableCell>
                      <TableCell>{item.screenshotCount}</TableCell>
                      <TableCell>
                        <Button size="sm" variant="secondary" onClick={() => void openEmployee(item)}>
                          View diary
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {selected ? (
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>
                {selected.employee.name} · {formatDate(date)}
              </CardTitle>
              <p className="mt-1 text-sm text-slate-500">
                Ten-minute timeline and screenshot gallery
              </p>
            </div>
            <div className="flex gap-2">
              <Link href={`/work-diary?employeeId=${selected.employee.id}&date=${date}`}>
                <Button size="sm" variant="ghost">
                  Open full diary
                </Button>
              </Link>
              <Button size="sm" variant="secondary" onClick={() => setSelected(null)}>
                Close
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {detailLoading ? <PageLoader /> : null}
            {!detailLoading && timeline.length === 0 ? (
              <EmptyState
                title="No intervals"
                description="This employee has no activity intervals for the selected date."
              />
            ) : null}
            {!detailLoading && timeline.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead>Mouse</TableHead>
                      <TableHead>Keyboard</TableHead>
                      <TableHead>Activity</TableHead>
                      <TableHead>Screenshot</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {timeline.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell>{timeRange(row.intervalStart, row.intervalEnd)}</TableCell>
                        <TableCell>{row.mouseClickCount}</TableCell>
                        <TableCell>{row.keyboardCount}</TableCell>
                        <TableCell>{row.activityPercent}%</TableCell>
                        <TableCell>
                          {row.screenshot ? (
                            <button
                              type="button"
                              className="inline-flex items-center gap-1 text-teal-700 hover:underline"
                              onClick={() => setPreview(row.screenshot!.url)}
                            >
                              <Camera className="h-4 w-4" />
                              View
                            </button>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}

            {!detailLoading && screenshots.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {screenshots.map((shot) => (
                  <button
                    key={shot.id}
                    type="button"
                    onClick={() => setPreview(shot.url)}
                    className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={shot.url} alt="" className="h-28 w-full object-cover" />
                    <div className="px-2 py-1.5 text-xs text-slate-600">
                      {formatDate(shot.capturedAt, true)}
                    </div>
                  </button>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {preview ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="max-h-[90vh] max-w-5xl overflow-auto rounded-xl bg-white p-2"
            onClick={(e) => e.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Screenshot" className="max-h-[85vh] w-auto" />
            <div className="mt-2 flex justify-end">
              <Button variant="secondary" onClick={() => setPreview(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
