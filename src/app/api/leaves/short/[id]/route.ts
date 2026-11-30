import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import { toDateOnly } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> } | { params: { id: string } };

const actionSchema = z.object({
  action: z.enum(["approve", "reject"]),
  remarks: z.string().optional().nullable(),
});

export async function PATCH(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const body = await request.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) return jsonError("Invalid input", 400, parsed.error.flatten());

    const record = await prisma.shortLeaveRecord.findUnique({
      where: { id },
      include: {
        employee: { select: { id: true, userId: true, firstName: true, lastName: true } },
      },
    });
    if (!record) return jsonError("Short leave not found", 404);
    if (record.status !== "PENDING") {
      return jsonError("Only pending short leaves can be reviewed", 400);
    }

    const status = parsed.data.action === "approve" ? "APPROVED" : "REJECTED";

    const updated = await prisma.$transaction(async (tx) => {
      let attendanceId = record.attendanceId;

      if (status === "APPROVED") {
        const date = toDateOnly(record.date);
        const att = await tx.attendance.upsert({
          where: {
            employeeId_date: { employeeId: record.employeeId, date },
          },
          create: {
            employeeId: record.employeeId,
            date,
            status: "SHORT_LEAVE",
            notes: `Short leave: ${record.reason || ""}`.trim(),
          },
          update: {
            status: "SHORT_LEAVE",
            notes: `Short leave: ${record.reason || ""}`.trim(),
          },
        });
        attendanceId = att.id;
      }

      return tx.shortLeaveRecord.update({
        where: { id },
        data: {
          status,
          reviewedById: user.id,
          remarks: parsed.data.remarks ?? null,
          attendanceId,
        },
        include: { employee: true },
      });
    });

    await createNotification({
      userId: record.employee.userId,
      title: `Short leave ${status.toLowerCase()}`,
      message: `Your short leave on ${record.date.toISOString().slice(0, 10)} was ${status.toLowerCase()}.`,
      type: "LEAVE",
      link: `/leaves/short`,
    });

    await createAuditLog({
      userId: user.id,
      action: `SHORT_LEAVE_${status}`,
      entityType: "ShortLeaveRecord",
      entityId: String(id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(updated);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
