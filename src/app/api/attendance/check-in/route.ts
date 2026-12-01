import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { determineLateAndEarly, isHolidayOrWeeklyOff } from "@/lib/attendance";
import { toDateOnly } from "@/lib/utils";
import { createAuditLog } from "@/lib/audit";
import { recordLateArrivalOnCheckIn } from "@/lib/leave-policy";
import { assertEmployeeActiveForOps } from "@/lib/employee-status";

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!user.employeeId) {
      return jsonError("No employee profile linked to this account", 400);
    }

    const access = await assertEmployeeActiveForOps(user.employeeId);
    if (!access.ok) return jsonError(access.message, access.status || 400);

    const now = new Date();
    const today = toDateOnly(now);

    const dayInfo = await isHolidayOrWeeklyOff(now, user.employeeId);
    if (dayInfo.holiday) {
      return jsonError(`Today is a holiday (${dayInfo.holidayName})`, 400);
    }
    if (dayInfo.weeklyOff) {
      return jsonError("Today is a week off", 400);
    }

    const existing = await prisma.attendance.findUnique({
      where: {
        employeeId_date: { employeeId: user.employeeId, date: today },
      },
    });

    if (existing?.checkIn) {
      return jsonError("Already checked in today", 400);
    }

    if (existing?.status === "ON_LEAVE") {
      return jsonError("You are marked on leave today", 400);
    }

    if (existing?.status === "WORK_FROM_HOME") {
      return jsonError("You are marked work from home today", 400);
    }

    const { isLate } = await determineLateAndEarly(now, null);
    const status = isLate ? "LATE" : "PRESENT";

    const record = existing
      ? await prisma.attendance.update({
          where: { id: existing.id },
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

    let lateArrival = null;
    if (isLate) {
      lateArrival = await recordLateArrivalOnCheckIn(user.employeeId, now, record.id);
    }

    const fresh = await prisma.attendance.findUnique({ where: { id: record.id } });

    await createAuditLog({
      userId: user.id,
      action: "CHECK_IN",
      entityType: "Attendance",
      entityId: String(record.id),
      details: lateArrival
        ? {
            lateArrivalId: lateArrival.id,
            usedRelaxation: lateArrival.usedRelaxation,
            convertedToShortLeave: lateArrival.convertedToShortLeave,
          }
        : undefined,
      ipAddress: getClientIp(request),
    });

    return jsonOk({ ...(fresh || record), lateArrival }, 201);
  });
}
