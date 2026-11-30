import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { canManageEmployees } from "@/lib/permissions";
import { EMPLOYMENT_STATUSES, isActiveEmploymentStatus } from "@/lib/employee-status";

type Ctx = { params: Promise<{ id: string }> } | { params: { id: string } };

const statusSchema = z.object({
  employmentStatus: z.enum(EMPLOYMENT_STATUSES),
  deactivationDate: z.string().optional().nullable(),
  lastWorkingDay: z.string().optional().nullable(),
  reason: z.string().max(255).optional().nullable(),
  remarks: z.string().max(2000).optional().nullable(),
});

function parseDateOnly(value?: string | null): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return undefined;
  return d;
}

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManageEmployees(user)) return jsonError("Forbidden", 403);
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const items = await prisma.employeeStatusHistory.findMany({
      where: { employeeId: id },
      include: {
        changedBy: {
          select: {
            id: true,
            email: true,
            employee: { select: { firstName: true, lastName: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return jsonOk({ items });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function PUT(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManageEmployees(user)) return jsonError("Forbidden", 403);

    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    if (user.employeeId === id && user.role === "EMPLOYEE") {
      return jsonError("Employees cannot change their own status", 403);
    }

    const employee = await prisma.employee.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        userId: true,
        employmentStatus: true,
        deactivationDate: true,
        lastWorkingDay: true,
        statusReason: true,
        statusRemarks: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
      },
    });
    if (!employee) return jsonError("Employee not found", 404);

    const parsed = statusSchema.safeParse(await request.json());
    if (!parsed.success) {
      return jsonError("Validation failed", 400, parsed.error.flatten());
    }

    const data = parsed.data;
    const deactivationDate = parseDateOnly(data.deactivationDate);
    const lastWorkingDay = parseDateOnly(data.lastWorkingDay);
    if (data.deactivationDate && deactivationDate === undefined) {
      return jsonError("Invalid deactivation date", 400);
    }
    if (data.lastWorkingDay && lastWorkingDay === undefined) {
      return jsonError("Invalid last working day", 400);
    }

    const becomingActive = isActiveEmploymentStatus(data.employmentStatus);
    if (!becomingActive) {
      const reason = (data.reason || "").trim();
      if (!reason) {
        return jsonError("Reason is required when deactivating an employee", 400);
      }
    }

    const nextDeactivationDate = becomingActive
      ? null
      : deactivationDate !== undefined
        ? deactivationDate
        : data.deactivationDate === undefined
          ? new Date()
          : deactivationDate;
    const nextLastWorkingDay = becomingActive
      ? lastWorkingDay !== undefined
        ? lastWorkingDay
        : null
      : lastWorkingDay !== undefined
        ? lastWorkingDay
        : employee.lastWorkingDay;
    const nextReason = becomingActive ? null : (data.reason || "").trim() || null;
    const nextRemarks =
      data.remarks !== undefined ? (data.remarks || "").trim() || null : employee.statusRemarks;

    const updated = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id },
        data: {
          employmentStatus: data.employmentStatus,
          deactivationDate: nextDeactivationDate,
          lastWorkingDay: nextLastWorkingDay,
          statusReason: nextReason,
          statusRemarks: nextRemarks,
        },
        include: {
          department: true,
          designation: true,
          user: { select: { id: true, isActive: true, email: true } },
        },
      });

      await tx.user.update({
        where: { id: employee.userId },
        data: { isActive: becomingActive },
      });

      await tx.employeeStatusHistory.create({
        data: {
          employeeId: id,
          fromStatus: employee.employmentStatus,
          toStatus: data.employmentStatus,
          deactivationDate: nextDeactivationDate,
          lastWorkingDay: nextLastWorkingDay,
          reason: nextReason || (data.reason || null),
          remarks: nextRemarks,
          changedByUserId: user.id,
        },
      });

      return emp;
    });

    await createAuditLog({
      userId: user.id,
      action: "EMPLOYMENT_STATUS_CHANGE",
      entityType: "Employee",
      entityId: String(id),
      details: {
        from: employee.employmentStatus,
        to: data.employmentStatus,
        deactivationDate: nextDeactivationDate,
        lastWorkingDay: nextLastWorkingDay,
        reason: nextReason,
        remarks: nextRemarks,
        employeeCode: employee.employeeCode,
      },
      ipAddress: getClientIp(request),
    });

    return jsonOk(updated);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
