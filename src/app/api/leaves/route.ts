import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { parseDateInput } from "@/lib/utils";
import { createAuditLog } from "@/lib/audit";
import { notifyRoleUsers } from "@/lib/notifications";
import { differenceInCalendarDays } from "date-fns";
import { countWorkingLeaveDays } from "@/lib/leave";
import {
  ensureEmployeeLeaveAllocations,
  evaluateSandwichLeave,
  getActivePolicy,
  getLeaveYearKey,
  getLeaveYearStartYear,
  getPolicyRules,
  validateCasualLeaveNotice,
} from "@/lib/leave-policy";

const applySchema = z.object({
  leaveTypeId: z.number().int(),
  startDate: z.string(),
  endDate: z.string(),
  dayType: z.enum(["FULL_DAY", "HALF_DAY", "SHORT_LEAVE"]).optional(),
  reason: z.string().min(1),
  attachmentPath: z.string().optional().nullable(),
  hrOverride: z.boolean().optional(),
  overrideRemarks: z.string().optional().nullable(),
});

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const employeeIdParam = searchParams.get("employeeId");
    const leaveTypeId = searchParams.get("leaveTypeId");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "20", 10)));

    const where: Prisma.LeaveRequestWhereInput = {};

    if (user.role === "EMPLOYEE") {
      if (!user.employeeId) return jsonError("No employee profile", 400);
      where.employeeId = user.employeeId;
    } else if (employeeIdParam) {
      where.employeeId = parseInt(employeeIdParam, 10);
    }

    if (status) where.status = status as Prisma.EnumLeaveRequestStatusFilter["equals"];
    if (leaveTypeId) where.leaveTypeId = parseInt(leaveTypeId, 10);

    const [total, items] = await Promise.all([
      prisma.leaveRequest.count({ where }),
      prisma.leaveRequest.findMany({
        where,
        include: {
          leaveType: true,
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
              department: { select: { name: true } },
            },
          },
          reviewedBy: { select: { id: true, email: true } },
          sandwichRecord: true,
          policy: { select: { id: true, name: true, leaveYearKey: true, version: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return jsonOk({
      items,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    });
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!user.employeeId) {
      return jsonError("No employee profile linked", 400);
    }

    const { assertEmployeeActiveForOps } = await import("@/lib/employee-status");
    const access = await assertEmployeeActiveForOps(user.employeeId);
    if (!access.ok) return jsonError(access.message, access.status || 400);

    const body = await request.json();
    const parsed = applySchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const data = parsed.data;
    const startDate = parseDateInput(data.startDate);
    const endDate = parseDateInput(data.endDate);
    if (endDate < startDate) {
      return jsonError("End date must be on or after start date", 400);
    }

    const dayType = data.dayType || "FULL_DAY";
    if (dayType === "HALF_DAY" && differenceInCalendarDays(endDate, startDate) !== 0) {
      return jsonError("Half-day leave must be for a single date", 400);
    }

    const leaveType = await prisma.leaveType.findFirst({
      where: { id: data.leaveTypeId, isActive: true },
    });
    if (!leaveType) return jsonError("Leave type not found", 404);

    const policy = await getActivePolicy();
    const rules = await getPolicyRules(policy);
    const leaveYearKey = getLeaveYearKey(startDate);
    const year = getLeaveYearStartYear(leaveYearKey);

    const totalDays = await countWorkingLeaveDays(startDate, endDate, dayType, user.employeeId);
    const sandwich = await evaluateSandwichLeave(
      startDate,
      endDate,
      dayType,
      rules,
      user.employeeId
    );

    let noticeDays: number | null = null;
    let noticeCompliant = true;
    const isCasual = leaveType.code === "CL";

    if (isCasual) {
      const notice = await validateCasualLeaveNotice(startDate, totalDays);
      noticeDays = notice.actualWorkingDays;
      noticeCompliant = notice.compliant;

      const canOverride =
        (user.role === "SUPER_ADMIN" || user.role === "HR_MANAGER") &&
        data.hrOverride &&
        !!data.overrideRemarks;

      if (!notice.compliant && notice.mode === "BLOCK" && !canOverride) {
        return jsonError(
          `Casual leave requires at least ${notice.requiredWorkingDays} working days advance notice (have ${notice.actualWorkingDays}).`,
          400,
          notice
        );
      }
    }

    const overlap = await prisma.leaveRequest.findFirst({
      where: {
        employeeId: user.employeeId,
        status: { in: ["PENDING", "APPROVED"] },
        startDate: { lte: endDate },
        endDate: { gte: startDate },
      },
    });
    if (overlap) {
      return jsonError("Overlapping leave request exists for these dates", 409);
    }

    await ensureEmployeeLeaveAllocations(user.employeeId, leaveYearKey);

    try {
      const leave = await prisma.$transaction(async (tx) => {
        let balance = await tx.leaveBalance.findUnique({
          where: {
            employeeId_leaveTypeId_year: {
              employeeId: user.employeeId!,
              leaveTypeId: data.leaveTypeId,
              year,
            },
          },
        });

        if (!balance) {
          balance = await tx.leaveBalance.create({
            data: {
              employeeId: user.employeeId!,
              leaveTypeId: data.leaveTypeId,
              year,
              leaveYearKey,
              allocated: leaveType.annualAllocation,
              used: 0,
              pending: 0,
              carriedForward: 0,
            },
          });
        }

        const available =
          Number(balance.allocated) +
          Number(balance.carriedForward) -
          Number(balance.used) -
          Number(balance.pending);

        if (totalDays > available) {
          throw new Error(`Insufficient leave balance. Available: ${available}`);
        }

        // If sandwich uses SWL balance, ensure SWL has enough for weekly-off days
        if (sandwich.flagged && sandwich.usesBalance && sandwich.includedWeeklyOffDays > 0) {
          const swlType = await tx.leaveType.findFirst({
            where: { code: { in: ["SWL", "SANDWICH"] }, isActive: true },
          });
          if (swlType) {
            let swlBalance = await tx.leaveBalance.findUnique({
              where: {
                employeeId_leaveTypeId_year: {
                  employeeId: user.employeeId!,
                  leaveTypeId: swlType.id,
                  year,
                },
              },
            });
            if (!swlBalance) {
              swlBalance = await tx.leaveBalance.create({
                data: {
                  employeeId: user.employeeId!,
                  leaveTypeId: swlType.id,
                  year,
                  leaveYearKey,
                  allocated: swlType.annualAllocation,
                  used: 0,
                  pending: 0,
                  carriedForward: 0,
                },
              });
            }
            const swlAvailable =
              Number(swlBalance.allocated) +
              Number(swlBalance.carriedForward) -
              Number(swlBalance.used) -
              Number(swlBalance.pending);
            if (sandwich.includedWeeklyOffDays > swlAvailable) {
              throw new Error(
                `Insufficient sandwich leave balance. Available: ${swlAvailable}, needed: ${sandwich.includedWeeklyOffDays}`
              );
            }
            await tx.leaveBalance.update({
              where: { id: swlBalance.id },
              data: { pending: { increment: sandwich.includedWeeklyOffDays } },
            });
          }
        }

        const hrOverride =
          !!data.hrOverride &&
          (user.role === "SUPER_ADMIN" || user.role === "HR_MANAGER") &&
          !!data.overrideRemarks;

        const requestRow = await tx.leaveRequest.create({
          data: {
            employeeId: user.employeeId!,
            leaveTypeId: data.leaveTypeId,
            startDate,
            endDate,
            dayType,
            totalDays,
            reason: data.reason,
            attachmentPath: data.attachmentPath ?? null,
            status: "PENDING",
            noticeDays,
            noticeCompliant: hrOverride ? true : noticeCompliant,
            sandwichAppliedDays: sandwich.flagged ? sandwich.appliedLeaveDays : null,
            sandwichWeeklyOffDays: sandwich.flagged ? sandwich.includedWeeklyOffDays : null,
            sandwichTotalDays: sandwich.flagged ? sandwich.totalCalculatedDays : null,
            sandwichUsesBalance: sandwich.usesBalance,
            hrOverride,
            overrideRemarks: hrOverride ? data.overrideRemarks : null,
            policyId: policy?.id ?? null,
          },
          include: {
            leaveType: true,
            employee: {
              select: { id: true, firstName: true, lastName: true, employeeCode: true },
            },
            sandwichRecord: true,
          },
        });

        await tx.leaveBalance.update({
          where: { id: balance.id },
          data: { pending: { increment: totalDays } },
        });

        if (sandwich.flagged) {
          const swlType = await tx.leaveType.findFirst({
            where: { code: { in: ["SWL", "SANDWICH"] }, isActive: true },
          });
          let sandwichBalanceBefore = 0;
          if (swlType) {
            const swlBal = await tx.leaveBalance.findUnique({
              where: {
                employeeId_leaveTypeId_year: {
                  employeeId: user.employeeId!,
                  leaveTypeId: swlType.id,
                  year,
                },
              },
            });
            if (swlBal) {
              sandwichBalanceBefore =
                Number(swlBal.allocated) +
                Number(swlBal.carriedForward) -
                Number(swlBal.used) -
                Number(swlBal.pending) +
                (sandwich.usesBalance ? sandwich.includedWeeklyOffDays : 0);
            }
          }

          await tx.sandwichLeaveRecord.create({
            data: {
              leaveRequestId: requestRow.id,
              employeeId: user.employeeId!,
              appliedLeaveDays: sandwich.appliedLeaveDays,
              includedWeeklyOffDays: sandwich.includedWeeklyOffDays,
              includedHolidayDays: sandwich.includedHolidayDays,
              totalCalculatedDays: sandwich.totalCalculatedDays,
              sandwichBalanceBefore,
              sandwichBalanceAfter: Math.max(
                0,
                sandwichBalanceBefore -
                  (sandwich.usesBalance ? sandwich.includedWeeklyOffDays : 0)
              ),
              deductionPreview: sandwich.usesBalance ? 0 : sandwich.includedWeeklyOffDays,
              hrConfirmed: false,
              notes: "Flagged for HR sandwich leave review",
            },
          });
        }

        return tx.leaveRequest.findUnique({
          where: { id: requestRow.id },
          include: {
            leaveType: true,
            employee: {
              select: { id: true, firstName: true, lastName: true, employeeCode: true },
            },
            sandwichRecord: true,
          },
        });
      });

      const noticeFlag =
        isCasual && !noticeCompliant
          ? " (notice period warning)"
          : "";
      const sandwichFlag = sandwich.flagged ? " (sandwich leave flagged)" : "";

      await notifyRoleUsers(["SUPER_ADMIN", "HR_MANAGER"], {
        title: "New leave request",
        message: `${leave!.employee.firstName} ${leave!.employee.lastName} applied for ${leave!.leaveType.name}${noticeFlag}${sandwichFlag}`,
        type: "LEAVE",
        link: `/leaves/${leave!.id}`,
      });

      await createAuditLog({
        userId: user.id,
        action: "APPLY_LEAVE",
        entityType: "LeaveRequest",
        entityId: String(leave!.id),
        details: {
          noticeCompliant,
          sandwichFlagged: sandwich.flagged,
          leaveYearKey,
        },
        ipAddress: getClientIp(request),
      });

      return jsonOk(
        {
          ...leave,
          warnings: {
            noticeCompliant,
            noticeDays,
            sandwich,
          },
        },
        201
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to apply leave";
      return jsonError(message, 400);
    }
  });
}
