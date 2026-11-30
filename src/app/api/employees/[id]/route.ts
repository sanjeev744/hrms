import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { canAccessEmployeeRecord, canManageEmployees } from "@/lib/permissions";
import { isActiveEmploymentStatus } from "@/lib/employee-status";

type Ctx =
  | { params: Promise<{ id: string }> }
  | { params: { id: string } };

async function resolveId(ctx: Ctx) {
  const params = await Promise.resolve(ctx.params);
  return Number(params.id);
}

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = await resolveId(ctx);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const employee = await prisma.employee.findFirst({
      where: { id, deletedAt: null },
      include: {
        department: true,
        designation: true,
        reportingManager: { select: { id: true, firstName: true, lastName: true, employeeCode: true } },
        user: { select: { id: true, isActive: true, lastLoginAt: true, role: true, email: true } },
        statusHistory: canManageEmployees(user)
          ? {
              take: 20,
              orderBy: { createdAt: "desc" },
              include: {
                changedBy: {
                  select: {
                    id: true,
                    email: true,
                    employee: { select: { firstName: true, lastName: true } },
                  },
                },
              },
            }
          : false,
      },
    });

    if (!employee) return jsonError("Employee not found", 404);
    if (!canAccessEmployeeRecord(user, employee.id, employee.userId)) {
      return jsonError("Forbidden", 403);
    }

    return jsonOk(employee);
  });
}

const optionalEmail = z
  .union([z.string().trim().email(), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v === "" ? null : v));

const updateSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  personalEmail: optionalEmail,
  mobile: z.string().optional().nullable(),
  dateOfBirth: z.string().optional().nullable(),
  gender: z.enum(["MALE", "FEMALE", "OTHER", "PREFER_NOT_TO_SAY"]).optional().nullable(),
  currentAddress: z.string().optional().nullable(),
  permanentAddress: z.string().optional().nullable(),
  emergencyContact: z.string().optional().nullable(),
  emergencyPhone: z.string().optional().nullable(),
  joiningDate: z.string().optional(),
  departmentId: z.number().optional().nullable(),
  designationId: z.number().optional().nullable(),
  reportingManagerId: z.number().optional().nullable(),
  employmentType: z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN"]).optional(),
  employmentStatus: z.enum(["ACTIVE", "INACTIVE", "RESIGNED", "TERMINATED"]).optional(),
  deactivationDate: z.string().optional().nullable(),
  /** Relieving date — stored as lastWorkingDay */
  relievingDate: z.string().optional().nullable(),
  lastWorkingDay: z.string().optional().nullable(),
  statusReason: z.string().max(255).optional().nullable(),
  statusRemarks: z.string().max(2000).optional().nullable(),
  workLocation: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
});

export async function PUT(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = await resolveId(ctx);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);
    const employee = await prisma.employee.findFirst({ where: { id, deletedAt: null } });
    if (!employee) return jsonError("Employee not found", 404);

    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Validation failed", 400, parsed.error.flatten());
    const data = parsed.data;

    if (user.role === "EMPLOYEE") {
      if (user.employeeId !== id) return jsonError("Forbidden", 403);
      // Employees cannot change their own employment status
      const updated = await prisma.employee.update({
        where: { id },
        data: {
          personalEmail:
            data.personalEmail !== undefined
              ? data.personalEmail
                ? data.personalEmail.toLowerCase()
                : null
              : undefined,
          mobile: data.mobile,
          currentAddress: data.currentAddress,
          permanentAddress: data.permanentAddress,
          emergencyContact: data.emergencyContact,
          emergencyPhone: data.emergencyPhone,
        },
      });
      return jsonOk(updated);
    }

    if (!canManageEmployees(user)) return jsonError("Forbidden", 403);

    const relievingRaw =
      data.relievingDate !== undefined
        ? data.relievingDate
        : data.lastWorkingDay !== undefined
          ? data.lastWorkingDay
          : undefined;

    // Setting a relieving date automatically marks the employee Inactive
    // (keeps RESIGNED / TERMINATED if already chosen).
    let nextStatus = data.employmentStatus;
    const relievingDateSet = Boolean(relievingRaw);
    if (relievingDateSet) {
      if (!nextStatus || nextStatus === "ACTIVE") {
        nextStatus = "INACTIVE";
      }
    }

    const statusChanging =
      nextStatus !== undefined && nextStatus !== employee.employmentStatus;

    const updated = await prisma.$transaction(async (tx) => {
      const becomingActive =
        nextStatus !== undefined ? isActiveEmploymentStatus(nextStatus) : undefined;

      const relievingDate = relievingRaw ? new Date(relievingRaw) : null;
      const autoDeactivationDate =
        relievingDateSet && becomingActive === false
          ? data.deactivationDate
            ? new Date(data.deactivationDate)
            : relievingDate
          : undefined;

      const emp = await tx.employee.update({
        where: { id },
        data: {
          firstName: data.firstName,
          lastName: data.lastName,
          personalEmail:
            data.personalEmail !== undefined
              ? data.personalEmail
                ? data.personalEmail.toLowerCase()
                : null
              : undefined,
          mobile: data.mobile,
          dateOfBirth: data.dateOfBirth ? new Date(data.dateOfBirth) : data.dateOfBirth === null ? null : undefined,
          gender: data.gender,
          currentAddress: data.currentAddress,
          permanentAddress: data.permanentAddress,
          emergencyContact: data.emergencyContact,
          emergencyPhone: data.emergencyPhone,
          joiningDate: data.joiningDate ? new Date(data.joiningDate) : undefined,
          departmentId: data.departmentId,
          designationId: data.designationId,
          reportingManagerId: data.reportingManagerId,
          employmentType: data.employmentType,
          employmentStatus: nextStatus,
          deactivationDate:
            becomingActive === true
              ? null
              : autoDeactivationDate !== undefined
                ? autoDeactivationDate
                : data.deactivationDate
                  ? new Date(data.deactivationDate)
                  : data.deactivationDate === null
                    ? null
                    : undefined,
          lastWorkingDay:
            relievingRaw !== undefined
              ? relievingRaw
                ? relievingDate
                : null
              : undefined,
          statusReason:
            becomingActive === true
              ? null
              : relievingDateSet && data.statusReason === undefined
                ? employee.statusReason || "Relieving date set"
                : data.statusReason !== undefined
                  ? data.statusReason
                  : undefined,
          statusRemarks:
            data.statusRemarks !== undefined ? data.statusRemarks : undefined,
          workLocation: data.workLocation,
        },
        include: { department: true, designation: true },
      });

      if (typeof data.isActive === "boolean") {
        await tx.user.update({
          where: { id: employee.userId },
          data: { isActive: data.isActive },
        });
      } else if (nextStatus) {
        await tx.user.update({
          where: { id: employee.userId },
          data: { isActive: isActiveEmploymentStatus(nextStatus) },
        });
      } else if (relievingDateSet) {
        await tx.user.update({
          where: { id: employee.userId },
          data: { isActive: false },
        });
      }

      if (statusChanging && nextStatus) {
        await tx.employeeStatusHistory.create({
          data: {
            employeeId: id,
            fromStatus: employee.employmentStatus,
            toStatus: nextStatus,
            deactivationDate: emp.deactivationDate,
            lastWorkingDay: emp.lastWorkingDay,
            reason: emp.statusReason,
            remarks: emp.statusRemarks,
            changedByUserId: user.id,
          },
        });
      }

      return emp;
    });

    await createAuditLog({
      userId: user.id,
      action: statusChanging ? "EMPLOYMENT_STATUS_CHANGE" : "UPDATE_EMPLOYEE",
      entityType: "Employee",
      entityId: String(id),
      details: {
        ...data,
        employmentStatus: nextStatus,
        autoInactivatedByRelievingDate: relievingDateSet || undefined,
      },
      ipAddress: getClientIp(request),
    });

    return jsonOk(updated);
  });
}

export async function PATCH(request: Request, ctx: Ctx) {
  return PUT(request, ctx);
}
