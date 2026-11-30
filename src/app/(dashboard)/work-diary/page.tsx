"use client";

import { useCallback, useEffect, useState } from "react";
import { Camera, Clock3, Keyboard, MousePointer2 } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { dateInputValue, formatDate, formatDuration } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageLoader } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { WorkTracker } from "@/components/activity/work-tracker";

type TimelineItem = {
  id: number;
  intervalStart: string;
  intervalEnd: string;
  mouseClickCount: number;
  keyboardCount: number;
  mouseMoveCount: number;
  activeSeconds: number;
  idleSeconds: number;
  activityPercent: number;
  isPaused: boolean;
  trackingScope: string;
  screenshot: { id: number; url: string; capturedAt: string } | null;
};

type DailyDiary = {
  mode: "daily";
  date: string;
  timeline: TimelineItem[];
  screenshots: Array<{ id: number; url: string; capturedAt: string; fileName: string }>;
  missingIntervals: Array<{ expectedStart: string; expectedEnd: string }>;
  summary: {
    activeSeconds: number;
    idleSeconds: number;
    activeLabel: string;
    idleLabel: string;
    avgActivity: number;
    mouseClicks: number;
    keyboardCount: number;
    mouseMoves: number;
    intervalCount: number;
    screenshotCount: number;
    startTime: string | null;
    endTime: string | null;
  };
  settings: { intervalMinutes: number };
};

type MonthlyDiary = {
  mode: "monthly";
  month: number;
  year: number;
  days: Array<{
    date: string;
    sessions: number;
    activeSeconds: number;
    idleSeconds: number;
    avgActivity: number;
    intervals: number;
    activeLabel: string;
    idleLabel: string;
  }>;
  totals: { activeSeconds: number; idleSeconds: number; sessions: number };
};

function timeRange(start: string, end: string) {
  const a = new Date(start);
  const b = new Date(end);
  const fmt = (d: Date) =>
    d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${fmt(a)}–${fmt(b)}`;
}

export default function WorkDiaryPage() {
  const today = dateInputValue(new Date());
  const [date, setDate] = useState(today);
  const [view, setView] = useState<"daily" | "monthly">("daily");
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const [daily, setDaily] = useState<DailyDiary | null>(null);
  const [monthly, setMonthly] = useState<MonthlyDiary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (view === "monthly") {
        const data = await fetchJson<MonthlyDiary>(
          `/api/activity/diary?month=${month}&year=${year}`
        );
        setMonthly(data);
        setDaily(null);
      } else {
        const data = await fetchJson<DailyDiary>(`/api/activity/diary?date=${date}`);
        setDaily(data);
        setMonthly(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load work diary");
    } finally {
      setLoading(false);
    }
  }, [date, view, month, year]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">My Work Diary</h2>
        <p className="text-sm text-slate-500">
          Ten-minute activity timeline, working hours, and consented screenshots.
        </p>
      </div>

      <WorkTracker onSessionChange={() => void load()} />

      <Card>
        <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <CardTitle>Diary view</CardTitle>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={view === "daily" ? "primary" : "secondary"}
                onClick={() => setView("daily")}
              >
                Daily
              </Button>
              <Button
                size="sm"
                variant={view === "monthly" ? "primary" : "secondary"}
                onClick={() => setView("monthly")}
              >
                Monthly
              </Button>
            </div>
            {view === "daily" ? (
              <div>
                <Label htmlFor="diary-date">Date</Label>
                <Input
                  id="diary-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
            ) : (
              <>
                <div>
                  <Label htmlFor="diary-month">Month</Label>
                  <Input
                    id="diary-month"
                    type="number"
                    min={1}
                    max={12}
                    value={month}
                    onChange={(e) => setMonth(Number(e.target.value))}
                  />
                </div>
                <div>
                  <Label htmlFor="diary-year">Year</Label>
                  <Input
                    id="diary-year"
                    type="number"
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                  />
                </div>
              </>
            )}
            <Button variant="secondary" onClick={() => void load()}>
              Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {error ? <Alert variant="error">{error}</Alert> : null}
          {loading ? <PageLoader /> : null}

          {!loading && view === "daily" && daily ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-xs text-slate-500">Working hours</div>
                  <div className="mt-1 flex items-center gap-2 font-semibold">
                    <Clock3 className="h-4 w-4 text-teal-700" />
                    {daily.summary.activeLabel}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Idle {daily.summary.idleLabel} · Avg {daily.summary.avgActivity}%
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-xs text-slate-500">Start / End</div>
                  <div className="mt-1 text-sm font-medium">
                    {daily.summary.startTime
                      ? formatDate(daily.summary.startTime, true)
                      : "—"}
                  </div>
                  <div className="text-sm text-slate-600">
                    {daily.summary.endTime
                      ? formatDate(daily.summary.endTime, true)
                      : "In progress / not ended"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-xs text-slate-500">Mouse / Keyboard</div>
                  <div className="mt-1 flex items-center gap-3 font-semibold">
                    <span className="inline-flex items-center gap-1">
                      <MousePointer2 className="h-4 w-4" />
                      {daily.summary.mouseClicks}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Keyboard className="h-4 w-4" />
                      {daily.summary.keyboardCount}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Moves {daily.summary.mouseMoves}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-xs text-slate-500">Intervals / Screenshots</div>
                  <div className="mt-1 font-semibold">
                    {daily.summary.intervalCount} / {daily.summary.screenshotCount}
                  </div>
                  {daily.missingIntervals.length ? (
                    <Badge variant="warning" className="mt-1">
                      {daily.missingIntervals.length} missing intervals
                    </Badge>
                  ) : null}
                </div>
              </div>

              {daily.timeline.length === 0 ? (
                <EmptyState
                  title="No activity intervals"
                  description="Start a work session to begin the 10-minute diary timeline."
                />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Time</TableHead>
                        <TableHead>Mouse</TableHead>
                        <TableHead>Keyboard</TableHead>
                        <TableHead>Moves</TableHead>
                        <TableHead>Active</TableHead>
                        <TableHead>Idle</TableHead>
                        <TableHead>Activity</TableHead>
                        <TableHead>Screenshot</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {daily.timeline.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="whitespace-nowrap font-medium">
                            {timeRange(row.intervalStart, row.intervalEnd)}
                            {row.isPaused ? (
                              <Badge variant="warning" className="ml-2">
                                Paused
                              </Badge>
                            ) : null}
                          </TableCell>
                          <TableCell>{row.mouseClickCount}</TableCell>
                          <TableCell>{row.keyboardCount}</TableCell>
                          <TableCell>{row.mouseMoveCount}</TableCell>
                          <TableCell>{formatDuration(row.activeSeconds)}</TableCell>
                          <TableCell>{formatDuration(row.idleSeconds)}</TableCell>
                          <TableCell>
                            <span
                              className={
                                row.activityPercent >= 70
                                  ? "font-semibold text-emerald-700"
                                  : row.activityPercent >= 40
                                    ? "font-semibold text-amber-700"
                                    : "font-semibold text-rose-700"
                              }
                            >
                              {row.activityPercent}%
                            </span>
                          </TableCell>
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
              )}

              {daily.screenshots.length > 0 ? (
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-slate-800">
                    Screenshot gallery
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {daily.screenshots.map((shot) => (
                      <button
                        key={shot.id}
                        type="button"
                        onClick={() => setPreview(shot.url)}
                        className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left hover:border-teal-300"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={shot.url}
                          alt={shot.fileName}
                          className="h-28 w-full object-cover"
                        />
                        <div className="px-2 py-1.5 text-xs text-slate-600">
                          {formatDate(shot.capturedAt, true)}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {!loading && view === "monthly" && monthly ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-xs text-slate-500">Total active</div>
                  <div className="mt-1 font-semibold">
                    {formatDuration(monthly.totals.activeSeconds)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-xs text-slate-500">Total idle</div>
                  <div className="mt-1 font-semibold">
                    {formatDuration(monthly.totals.idleSeconds)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-xs text-slate-500">Sessions</div>
                  <div className="mt-1 font-semibold">{monthly.totals.sessions}</div>
                </div>
              </div>
              {monthly.days.length === 0 ? (
                <EmptyState title="No monthly activity" description="No work sessions in this month." />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Sessions</TableHead>
                        <TableHead>Active</TableHead>
                        <TableHead>Idle</TableHead>
                        <TableHead>Intervals</TableHead>
                        <TableHead>Avg activity</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {monthly.days.map((day) => (
                        <TableRow key={day.date}>
                          <TableCell>
                            <button
                              type="button"
                              className="font-medium text-teal-700 hover:underline"
                              onClick={() => {
                                setDate(day.date);
                                setView("daily");
                              }}
                            >
                              {formatDate(day.date)}
                            </button>
                          </TableCell>
                          <TableCell>{day.sessions}</TableCell>
                          <TableCell>{day.activeLabel}</TableCell>
                          <TableCell>{day.idleLabel}</TableCell>
                          <TableCell>{day.intervals}</TableCell>
                          <TableCell>{day.avgActivity}%</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {preview ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-5xl overflow-auto rounded-xl bg-white p-2"
            onClick={(e) => e.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Screenshot preview" className="max-h-[85vh] w-auto" />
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
