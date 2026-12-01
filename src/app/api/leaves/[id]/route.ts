import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { createNotification, notifyRoleUsers } from "@/lib/notifications";
import { eachDayOfInterval } from "date-fns";
import { isHolidayOrWeeklyOff } from "@/lib/attendance";
import { toDateOnly } from "@/lib/utils";
import { getLeaveYearKey, getLeaveYearStartYear } from "@/lib/leave-policy";

type Ctx = { params: Promise<{ id: string }> } | { params: { id: string } };

const actionSchema = z.object({
  action: z.enum(["approve", "reject", "cancel"]),
  reviewRemarks: z.string().optional().nullable(),
  hrOverride: z.boolean().optional(),
  overrideRemarks: z.string().optional().nullable(),
  confirmSandwich: z.boolean().optional(),
});

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const leave = await prisma.leaveRequest.findUnique({
      where: { id },
      include: {
        leaveType: true,
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            userId: true,
            department: { select: { name: true } },
          },
        },
        reviewedBy: { select: { id: true, email: true } },
        sandwichRecord: true,
        policy: { select: { id: true, name: true, leaveYearKey: true, version: true, pdfPath: true } },
      },
    });

    if (!leave) return jsonError("Leave request not found", 404);
    if (user.role === "EMPLOYEE" && user.employeeId !== leave.employeeId) {
      return jsonError("Forbidden", 403);
    }

    return jsonOk(leave);
  });
}

export async function PATCH(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const body = await request.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const { action, reviewRemarks, hrOverride, overrideRemarks, confirmSandwich } = parsed.data;

    const leave = await prisma.leaveRequest.findUnique({
      where: { id },
      include: {
        leaveType: true,
        employee: { select: { id: true, userId: true, firstName: true, lastName: true } },
        sandwichRecord: true,
      },
    });
    if (!leave) return jsonError("Leave request not found", 404);

    if (action === "cancel") {
      if (user.role === "EMPLOYEE" && user.employeeId !== leave.employeeId) {
        return jsonError("Forbidden", 403);
      }
      if (!["PENDING", "APPROVED"].includes(leave.status)) {
        return jsonError("Only pending or approved leaves can be cancelled", 400);
      }
    } else {
      if (user.role === "EMPLOYEE") return jsonError("Forbidden", 403);
      if (leave.status !== "PENDING") {
        return jsonError("Only pending leaves can be approved or rejected", 400);
      }
    }

    const leaveYearKey = getLeaveYearKey(leave.startDate);
    const year = getLeaveYearStartYear(leaveYearKey);
    const totalDays = Number(leave.totalDays);
    const sandwichOffDays = Number(leave.sandwichWeeklyOffDays || 0);

    const updated = await prisma.$transaction(async (tx) => {
      const balance = await tx.leaveBalance.findUnique({
        where: {
          employeeId_leaveTypeId_year: {
            employeeId: leave.employeeId,
            leaveTypeId: leave.leaveTypeId,
            year,
          },
        },
      });

      const swlType = await tx.leaveType.findFirst({
        where: { code: { in: ["SWL", "SANDWICH"] }, isActive: true },
      });
      const swlBalance =
        swlType && leave.sandwichUsesBalance
          ? await tx.leaveBalance.findUnique({
              where: {
                employeeId_leaveTypeId_year: {
                  employeeId: leave.employeeId,
                  leaveTypeId: swlType.id,
                  year,
                },
              },
            })
          : null;

      if (action === "approve") {
        if (!leave.noticeCompliant && !(hrOverride || leave.hrOverride)) {
          // Allow approve with override remarks when notice flagged
          if (!overrideRemarks && !reviewRemarks) {
            // Soft warning path: still allow HR to approve; flag override if provided
          }
        }

        if (balance) {
          await tx.leaveBalance.update({
            where: { id: balance.id },
            data: {
              pending: { decrement: totalDays },
              used: { increment: totalDays },
            },
          });
        }

        if (swlBalance && sandwichOffDays > 0 && leave.sandwichUsesBalance) {
          await tx.leaveBalance.update({
            where: { id: swlBalance.id },
            data: {
              pending: { decrement: sandwichOffDays },
              used: { increment: sandwichOffDays },
            },
          });
        }

        if (leave.sandwichRecord) {
          await tx.sandwichLeaveRecord.update({
            where: { id: leave.sandwichRecord.id },
            data: {
              hrConfirmed: confirmSandwich !== false,
              notes: reviewRemarks || leave.sandwichRecord.notes,
              sandwichBalanceAfter: swlBalance
                ? Math.max(
                    0,
                    Number(swlBalance.allocated) +
                      Number(swlBalance.carriedForward) -
                      Number(swlBalance.used) -
                      Number(swlBalance.pending) -
                      sandwichOffDays
                  )
                : leave.sandwichRecord.sandwichBalanceAfter,
            },
          });
        }

        const days = eachDayOfInterval({ start: leave.startDate, end: leave.endDate });
        for (const day of days) {
          const info = await isHolidayOrWeeklyOff(day, leave.employeeId);
          if (info.weeklyOff || info.holiday) continue;
          const date = toDateOnly(day);
          await tx.attendance.upsert({
            where: {
              employeeId_date: { employeeId: leave.employeeId, date },
            },
            create: {
              employeeId: leave.employeeId,
              date,
              status: "ON_LEAVE",
              notes: `Leave: ${leave.leaveType.name}`,
            },
            update: {
              status: "ON_LEAVE",
              notes: `Leave: ${leave.leaveType.name}`,
            },
          });
        }

        const applyOverride =
          (!leave.noticeCompliant && (hrOverride || !!overrideRemarks || !!reviewRemarks)) ||
          leave.hrOverride;

        return tx.leaveRequest.update({
          where: { id },
          data: {
            status: "APPROVED",
            reviewedById: user.id,
            reviewedAt: new Date(),
            reviewRemarks: reviewRemarks ?? null,
            hrOverride: applyOverride,
            overrideRemarks:
              overrideRemarks ||
              (applyOverride && !leave.noticeCompliant
                ? reviewRemarks || leave.overrideRemarks
                : leave.overrideRemarks),
            noticeCompliant: applyOverride ? true : leave.noticeCompliant,
          },
          include: { leaveType: true, employee: true, sandwichRecord: true },
        });
      }

      if (action === "reject") {
        if (balance && leave.status === "PENDING") {
          await tx.leaveBalance.update({
            where: { id: balance.id },
            data: { pending: { decrement: totalDays } },
          });
        }
        if (swlBalance && sandwichOffDays > 0 && leave.sandwichUsesBalance) {
          await tx.leaveBalance.update({
            where: { id: swlBalance.id },
            data: { pending: { decrement: sandwichOffDays } },
          });
        }

        return tx.leaveRequest.update({
          where: { id },
          data: {
            status: "REJECTED",
            reviewedById: user.id,
            reviewedAt: new Date(),
            reviewRemarks: reviewRemarks ?? null,
          },
          include: { leaveType: true, employee: true, sandwichRecord: true },
        });
      }

      // cancel
      if (balance) {
        if (leave.status === "PENDING") {
          await tx.leaveBalance.update({
            where: { id: balance.id },
            data: { pending: { decrement: totalDays } },
          });
          if (swlBalance && sandwichOffDays > 0 && leave.sandwichUsesBalance) {
            await tx.leaveBalance.update({
              where: { id: swlBalance.id },
              data: { pending: { decrement: sandwichOffDays } },
            });
          }
        } else if (leave.status === "APPROVED") {
          await tx.leaveBalance.update({
            where: { id: balance.id },
            data: { used: { decrement: totalDays } },
          });
          if (swlBalance && sandwichOffDays > 0 && leave.sandwichUsesBalance) {
            await tx.leaveBalance.update({
              where: { id: swlBalance.id },
              data: { used: { decrement: sandwichOffDays } },
            });
          }

          const days = eachDayOfInterval({ start: leave.startDate, end: leave.endDate });
          for (const day of days) {
            const date = toDateOnly(day);
            const att = await tx.attendance.findUnique({
              where: { employeeId_date: { employeeId: leave.employeeId, date } },
            });
            if (att?.status === "ON_LEAVE") {
              await tx.attendance.delete({ where: { id: att.id } });
            }
          }
        }
      }

      return tx.leaveRequest.update({
        where: { id },
        data: {
          status: "CANCELLED",
          reviewedById: user.id,
          reviewedAt: new Date(),
          reviewRemarks: reviewRemarks ?? "Cancelled",
        },
        include: { leaveType: true, employee: true, sandwichRecord: true },
      });
    });

    if (action === "approve" || action === "reject") {
      await createNotification({
        userId: leave.employee.userId,
        title: `Leave ${action === "approve" ? "approved" : "rejected"}`,
        message: `Your ${leave.leaveType.name} request was ${action}d.`,
        type: "LEAVE",
        link: `/leaves/${leave.id}`,
      });
    } else {
      await notifyRoleUsers(["SUPER_ADMIN", "HR_MANAGER"], {
        title: "Leave cancelled",
        message: `${leave.employee.firstName} ${leave.employee.lastName} cancelled a leave request`,
        type: "LEAVE",
        link: `/leaves/${leave.id}`,
      });
    }

    await createAuditLog({
      userId: user.id,
      action: `LEAVE_${action.toUpperCase()}`,
      entityType: "LeaveRequest",
      entityId: String(id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(updated);
  });
}
