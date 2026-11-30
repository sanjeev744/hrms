import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk } from "@/lib/api";
import { formatDuration } from "@/lib/activity-monitoring";
import { dateInputValue, fullName } from "@/lib/utils";

export async function GET(request: Request) {
  return withAuth(async () => {
    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date") || dateInputValue(new Date());
    const q = (searchParams.get("q") || "").trim();
    const employeeId = searchParams.get("employeeId");

    const dayStart = new Date(`${date}T00:00:00.000Z`);
    const dayEnd = new Date(`${date}T23:59:59.999Z`);

    const employees = await prisma.employee.findMany({
      where: {
        deletedAt: null,
        employmentStatus: "ACTIVE",
        ...(employeeId ? { id: Number(employeeId) } : {}),
        ...(q
          ? {
              OR: [
                { firstName: { contains: q } },
                { lastName: { contains: q } },
                { employeeCode: { contains: q } },
                { email: { contains: q } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        employeeCode: true,
        firstName: true,
        lastName: true,
        email: true,
        department: { select: { name: true } },
      },
      orderBy: { employeeCode: "asc" },
      take: 200,
    });

    const employeeIds = employees.map((e) => e.id);
    const [sessions, logs, shots] = await Promise.all([
      prisma.employeeWorkSession.findMany({
        where: {
          employeeId: { in: employeeIds },
          startedAt: { gte: dayStart, lte: dayEnd },
        },
      }),
      prisma.employeeActivityLog.findMany({
        where: {
          employeeId: { in: employeeIds },
          intervalStart: { gte: dayStart, lte: dayEnd },
        },
      }),
      prisma.employeeActivityScreenshot.findMany({
        where: {
          employeeId: { in: employeeIds },
          deletedAt: null,
          capturedAt: { gte: dayStart, lte: dayEnd },
        },
      }),
    ]);

    const items = employees.map((emp) => {
      const empSessions = sessions.filter((s) => s.employeeId === emp.id);
      const empLogs = logs.filter((l) => l.employeeId === emp.id);
      const empShots = shots.filter((s) => s.employeeId === emp.id);
      const activeSeconds = empLogs.reduce((s, l) => s + l.activeSeconds, 0);
      const idleSeconds = empLogs.reduce((s, l) => s + l.idleSeconds, 0);
      const avgActivity =
        empLogs.length > 0
          ? empLogs.reduce((s, l) => s + Number(l.activityPercent), 0) / empLogs.length
          : 0;
      const activeSession = empSessions.find((s) => !s.endedAt);

      return {
        employee: {
          id: emp.id,
          employeeCode: emp.employeeCode,
          name: fullName(emp.firstName, emp.lastName),
          email: emp.email,
          department: emp.department?.name || null,
        },
        sessionCount: empSessions.length,
        activeSession: Boolean(activeSession),
        activeLabel: formatDuration(activeSeconds),
        idleLabel: formatDuration(idleSeconds),
        avgActivity: Math.round(avgActivity * 100) / 100,
        intervalCount: empLogs.length,
        screenshotCount: empShots.length,
        mouseClicks: empLogs.reduce((s, l) => s + l.mouseClickCount, 0),
        keyboardCount: empLogs.reduce((s, l) => s + l.keyboardCount, 0),
        startTime: empSessions[0]?.startedAt || null,
        endTime: empSessions.filter((s) => s.endedAt).slice(-1)[0]?.endedAt || null,
      };
    });

    return jsonOk({
      date,
      items,
      totals: {
        employeesTracked: items.filter((i) => i.intervalCount > 0 || i.sessionCount > 0).length,
        activeNow: items.filter((i) => i.activeSession).length,
        screenshots: items.reduce((s, i) => s + i.screenshotCount, 0),
      },
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
