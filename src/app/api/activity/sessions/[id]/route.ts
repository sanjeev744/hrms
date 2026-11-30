import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { calculateWorkHours, determineLateAndEarly } from "@/lib/attendance";

type Ctx = { params: { id: string } };

const patchSchema = z.object({
  action: z.enum(["pause", "resume", "end"]),
});

export async function PATCH(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!user.employeeId) return jsonError("No employee profile", 400);
    const id = Number(ctx.params.id);
    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid action", 400);

    const session = await prisma.employeeWorkSession.findFirst({
      where: { id, employeeId: user.employeeId },
    });
    if (!session) return jsonError("Work session not found", 404);
    if (session.endedAt) return jsonError("Session already ended", 400);

    const now = new Date();

    if (parsed.data.action === "pause") {
      if (session.status !== "ACTIVE") return jsonError("Session is not active", 400);
      const updated = await prisma.employeeWorkSession.update({
        where: { id },
        data: { status: "PAUSED" },
      });
      return jsonOk(updated);
    }

    if (parsed.data.action === "resume") {
      if (session.status !== "PAUSED") return jsonError("Session is not paused", 400);
      const updated = await prisma.employeeWorkSession.update({
        where: { id },
        data: { status: "ACTIVE" },
      });
      return jsonOk(updated);
    }

    // end
    const logs = await prisma.employeeActivityLog.findMany({
      where: { workSessionId: id },
    });
    const totalActive = logs.reduce((s, l) => s + l.activeSeconds, 0);
    const totalIdle = logs.reduce((s, l) => s + l.idleSeconds, 0);
    const totalClicks = logs.reduce((s, l) => s + l.mouseClickCount, 0);
    const totalKeys = logs.reduce((s, l) => s + l.keyboardCount, 0);
    const totalMoves = logs.reduce((s, l) => s + l.mouseMoveCount, 0);
    const avg =
      logs.length > 0
        ? logs.reduce((s, l) => s + Number(l.activityPercent), 0) / logs.length
        : 0;

    const updated = await prisma.employeeWorkSession.update({
      where: { id },
      data: {
        endedAt: now,
        status: "ENDED",
        totalActiveSeconds: totalActive,
        totalIdleSeconds: totalIdle,
        totalMouseClicks: totalClicks,
        totalKeyPresses: totalKeys,
        totalMouseMoves: totalMoves,
        avgActivityPercent: Math.round(avg * 100) / 100,
      },
    });

    // Sync attendance check-out if not already set (does not alter payroll rules)
    if (session.attendanceId) {
      const attendance = await prisma.attendance.findUnique({
        where: { id: session.attendanceId },
      });
      if (attendance?.checkIn && !attendance.checkOut) {
        const totalHours = await calculateWorkHours(attendance.checkIn, now);
        const flags = await determineLateAndEarly(attendance.checkIn, now);
        let status = attendance.status;
        if (totalHours < 4) status = "HALF_DAY";
        else if (flags.isLate) status = "LATE";
        else if (status !== "LATE" && status !== "HALF_DAY") status = "PRESENT";

        await prisma.attendance.update({
          where: { id: attendance.id },
          data: {
            checkOut: now,
            totalHours,
            isEarlyDeparture: flags.isEarlyDeparture,
            status,
          },
        });
      }
    }

    await createAuditLog({
      userId: user.id,
      action: "END_WORK_SESSION",
      entityType: "EmployeeWorkSession",
      entityId: String(id),
      details: { avgActivityPercent: updated.avgActivityPercent },
      ipAddress: getClientIp(request),
    });

    return jsonOk(updated);
  });
}
