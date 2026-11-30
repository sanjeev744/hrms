import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { isHrOrAdmin } from "@/lib/permissions";
import { formatDuration, getActivityMonitoringSettings } from "@/lib/activity-monitoring";
import { dateInputValue } from "@/lib/utils";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date") || dateInputValue(new Date());
    const month = searchParams.get("month");
    const year = searchParams.get("year");
    let employeeId = user.employeeId || undefined;

    if (isHrOrAdmin(user) && searchParams.get("employeeId")) {
      employeeId = Number(searchParams.get("employeeId"));
    }
    if (!employeeId) return jsonError("Employee required", 400);
    if (!isHrOrAdmin(user) && user.employeeId !== employeeId) {
      return jsonError("Forbidden", 403);
    }

    const settings = await getActivityMonitoringSettings();

    // Monthly summary mode
    if (month && year) {
      const start = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
      const end = new Date(Date.UTC(Number(year), Number(month), 0, 23, 59, 59));
      const sessions = await prisma.employeeWorkSession.findMany({
        where: {
          employeeId,
          startedAt: { gte: start, lte: end },
        },
        orderBy: { startedAt: "asc" },
      });
      const logs = await prisma.employeeActivityLog.findMany({
        where: {
          employeeId,
          intervalStart: { gte: start, lte: end },
        },
      });

      const byDay = new Map<
        string,
        {
          date: string;
          sessions: number;
          activeSeconds: number;
          idleSeconds: number;
          avgActivity: number;
          intervals: number;
        }
      >();

      for (const s of sessions) {
        const key = dateInputValue(s.startedAt);
        const row = byDay.get(key) || {
          date: key,
          sessions: 0,
          activeSeconds: 0,
          idleSeconds: 0,
          avgActivity: 0,
          intervals: 0,
        };
        row.sessions += 1;
        row.activeSeconds += s.totalActiveSeconds;
        row.idleSeconds += s.totalIdleSeconds;
        byDay.set(key, row);
      }
      for (const log of logs) {
        const key = dateInputValue(log.intervalStart);
        const row = byDay.get(key) || {
          date: key,
          sessions: 0,
          activeSeconds: 0,
          idleSeconds: 0,
          avgActivity: 0,
          intervals: 0,
        };
        row.intervals += 1;
        row.avgActivity += Number(log.activityPercent);
        byDay.set(key, row);
      }

      const days = Array.from(byDay.values())
        .map((d) => ({
          ...d,
          avgActivity: d.intervals ? Math.round((d.avgActivity / d.intervals) * 100) / 100 : 0,
          activeLabel: formatDuration(d.activeSeconds),
          idleLabel: formatDuration(d.idleSeconds),
        }))
        .sort((a, b) => a.date.localeCompare(b.date));

      return jsonOk({
        mode: "monthly",
        month: Number(month),
        year: Number(year),
        days,
        totals: {
          activeSeconds: days.reduce((s, d) => s + d.activeSeconds, 0),
          idleSeconds: days.reduce((s, d) => s + d.idleSeconds, 0),
          sessions: days.reduce((s, d) => s + d.sessions, 0),
        },
        settings,
      });
    }

    const dayStart = new Date(`${date}T00:00:00.000Z`);
    const dayEnd = new Date(`${date}T23:59:59.999Z`);

    const [sessions, intervals, screenshots, attendance] = await Promise.all([
      prisma.employeeWorkSession.findMany({
        where: {
          employeeId,
          startedAt: { gte: dayStart, lte: dayEnd },
        },
        orderBy: { startedAt: "asc" },
      }),
      prisma.employeeActivityLog.findMany({
        where: {
          employeeId,
          intervalStart: { gte: dayStart, lte: dayEnd },
        },
        orderBy: { intervalStart: "asc" },
      }),
      prisma.employeeActivityScreenshot.findMany({
        where: {
          employeeId,
          deletedAt: null,
          capturedAt: { gte: dayStart, lte: dayEnd },
        },
        orderBy: { capturedAt: "asc" },
      }),
      prisma.attendance.findFirst({
        where: {
          employeeId,
          date: dayStart,
        },
      }),
    ]);

    const expectedIntervalMs = settings.intervalMinutes * 60 * 1000;
    const missingIntervals: Array<{ expectedStart: string; expectedEnd: string }> = [];
    for (const session of sessions.filter((s) => s.status !== "ENDED" || s.endedAt)) {
      const end = session.endedAt || new Date();
      let cursor = new Date(session.startedAt);
      while (cursor.getTime() + expectedIntervalMs <= end.getTime() + 1000) {
        const expectedEnd = new Date(cursor.getTime() + expectedIntervalMs);
        const found = intervals.some(
          (i) =>
            i.workSessionId === session.id &&
            Math.abs(i.intervalStart.getTime() - cursor.getTime()) < 90_000
        );
        if (!found) {
          missingIntervals.push({
            expectedStart: cursor.toISOString(),
            expectedEnd: expectedEnd.toISOString(),
          });
        }
        cursor = expectedEnd;
      }
    }

    const screenshotMap = new Map(screenshots.map((s) => [s.id, s]));
    const timeline = intervals.map((interval) => {
      const shot = interval.screenshotId ? screenshotMap.get(interval.screenshotId) : null;
      return {
        ...interval,
        activityPercent: Number(interval.activityPercent),
        screenshot: shot
          ? { ...shot, url: `/api/files/${shot.filePath}` }
          : null,
      };
    });

    const activeSeconds = intervals.reduce((s, i) => s + i.activeSeconds, 0);
    const idleSeconds = intervals.reduce((s, i) => s + i.idleSeconds, 0);
    const avgActivity =
      intervals.length > 0
        ? intervals.reduce((s, i) => s + Number(i.activityPercent), 0) / intervals.length
        : 0;

    return jsonOk({
      mode: "daily",
      date,
      attendance,
      sessions,
      timeline,
      screenshots: screenshots.map((s) => ({ ...s, url: `/api/files/${s.filePath}` })),
      missingIntervals,
      summary: {
        activeSeconds,
        idleSeconds,
        activeLabel: formatDuration(activeSeconds),
        idleLabel: formatDuration(idleSeconds),
        avgActivity: Math.round(avgActivity * 100) / 100,
        mouseClicks: intervals.reduce((s, i) => s + i.mouseClickCount, 0),
        keyboardCount: intervals.reduce((s, i) => s + i.keyboardCount, 0),
        mouseMoves: intervals.reduce((s, i) => s + i.mouseMoveCount, 0),
        intervalCount: intervals.length,
        screenshotCount: screenshots.length,
        startTime: sessions[0]?.startedAt || attendance?.checkIn || null,
        endTime:
          sessions.filter((s) => s.endedAt).slice(-1)[0]?.endedAt ||
          attendance?.checkOut ||
          null,
      },
      settings,
    });
  });
}
