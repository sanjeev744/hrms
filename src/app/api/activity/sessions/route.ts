import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { determineLateAndEarly, isHolidayOrWeeklyOff } from "@/lib/attendance";
import { toDateOnly } from "@/lib/utils";
import {
  getActiveWorkSession,
  getLatestConsent,
  getActivityMonitoringSettings,
} from "@/lib/activity-monitoring";

const startSchema = z.object({
  screenShareGranted: z.boolean().optional().default(false),
});

export async function GET() {
  return withAuth(async ({ user }) => {
    if (!user.employeeId) return jsonError("No employee profile", 400);
    const session = await getActiveWorkSession(user.employeeId);
    const settings = await getActivityMonitoringSettings();
    return jsonOk({ session, settings });
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!user.employeeId) return jsonError("No employee profile", 400);

    const { assertEmployeeActiveForOps } = await import("@/lib/employee-status");
    const access = await assertEmployeeActiveForOps(user.employeeId);
    if (!access.ok) return jsonError(access.message, access.status || 400);

    const parsed = startSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return jsonError("Invalid input", 400);

    const consent = await getLatestConsent(user.employeeId);
    if (!consent?.activityConsent || !consent.disclosureAccepted) {
      return jsonError("Please accept monitoring consent before starting work", 400);
    }

    const existingSession = await getActiveWorkSession(user.employeeId);
    if (existingSession) {
      return jsonError("A work session is already active", 400);
    }

    const now = new Date();
    const today = toDateOnly(now);
    const dayInfo = await isHolidayOrWeeklyOff(now, user.employeeId);
    if (dayInfo.holiday) {
      return jsonError(`Today is a holiday (${dayInfo.holidayName})`, 400);
    }
    if (dayInfo.weeklyOff) {
      return jsonError("Today is a week off", 400);
    }

    let attendance = await prisma.attendance.findUnique({
      where: { employeeId_date: { employeeId: user.employeeId, date: today } },
    });

    if (attendance?.status === "ON_LEAVE") {
      return jsonError("You are marked on leave today", 400);
    }

    if (!attendance?.checkIn) {
      const { isLate } = await determineLateAndEarly(now, null);
      const status = isLate ? "LATE" : "PRESENT";
      attendance = attendance
        ? await prisma.attendance.update({
            where: { id: attendance.id },
            data: { checkIn: now, status, isLate },
          })
        : await prisma.attendance.create({
            data: {
              employeeId: user.employeeId,
              date: today,
              checkIn: now,
              status,
              isLate,
            },
          });
    }

    const settings = await getActivityMonitoringSettings();
    const session = await prisma.employeeWorkSession.create({
      data: {
        employeeId: user.employeeId,
        attendanceId: attendance.id,
        startedAt: now,
        status: "ACTIVE",
        trackingScope: parsed.data.screenShareGranted ? "SCREEN_SHARE" : settings.trackingScope,
        screenshotConsent: Boolean(consent.screenshotConsent),
        activityConsent: true,
        screenShareGranted: Boolean(parsed.data.screenShareGranted),
      },
    });

    await createAuditLog({
      userId: user.id,
      action: "START_WORK_SESSION",
      entityType: "EmployeeWorkSession",
      entityId: String(session.id),
      details: {
        screenShareGranted: session.screenShareGranted,
        screenshotConsent: session.screenshotConsent,
      },
      ipAddress: getClientIp(request),
    });

    return jsonOk({ session, attendance, settings }, 201);
  });
}
