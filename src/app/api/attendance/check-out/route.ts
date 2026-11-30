import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { calculateWorkHours, determineLateAndEarly } from "@/lib/attendance";
import { toDateOnly } from "@/lib/utils";
import { createAuditLog } from "@/lib/audit";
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

    const existing = await prisma.attendance.findUnique({
      where: {
        employeeId_date: { employeeId: user.employeeId, date: today },
      },
    });

    if (!existing?.checkIn) {
      return jsonError("Please check in first", 400);
    }
    if (existing.checkOut) {
      return jsonError("Already checked out today", 400);
    }

    const totalHours = await calculateWorkHours(existing.checkIn, now);
    const { isEarlyDeparture, isLate } = await determineLateAndEarly(existing.checkIn, now);

    let status = existing.status;
    if (totalHours < 4) status = "HALF_DAY";
    else if (isLate) status = "LATE";
    else status = "PRESENT";

    const record = await prisma.attendance.update({
      where: { id: existing.id },
      data: {
        checkOut: now,
        totalHours,
        isEarlyDeparture,
        status,
      },
    });

    await createAuditLog({
      userId: user.id,
      action: "CHECK_OUT",
      entityType: "Attendance",
      entityId: String(record.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(record);
  });
}
