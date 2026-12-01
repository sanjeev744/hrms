import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { hashPassword } from "@/lib/auth";
import { generateEmployeeCode } from "@/lib/employee-id";
import { createAuditLog } from "@/lib/audit";
import { canManageEmployees } from "@/lib/permissions";
import { isActiveEmploymentStatus } from "@/lib/employee-status";
import { Prisma } from "@prisma/client";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") || searchParams.get("search") || "").trim();
    const departmentId = searchParams.get("departmentId");
    const designationId = searchParams.get("designationId");
    const status = searchParams.get("status");
    const includeSuperAdmin =
      searchParams.get("includeSuperAdmin") === "1" ||
      searchParams.get("includeSuperAdmin") === "true";
    const lite =
      searchParams.get("lite") === "1" ||
      searchParams.get("lite") === "true" ||
      searchParams.get("fields") === "minimal";
    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const pageSize = Math.min(
      lite ? 500 : 200,
      Math.max(1, Number(searchParams.get("pageSize") || (lite ? 200 : 10)))
    );

    if (user.role === "EMPLOYEE") {
      if (!user.employeeId) return jsonOk({ items: [], total: 0, page, pageSize });
      if (lite) {
        const item = await prisma.employee.findUnique({
          where: { id: user.employeeId },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            employmentStatus: true,
          },
        });
        if (!item) return jsonOk({ items: [], total: 0, page: 1, pageSize });
        return jsonOk({
          items: [
            {
              id: item.id,
              firstName: item.firstName,
              lastName: item.lastName,
              fullName: `${item.firstName} ${item.lastName}`.trim(),
              employeeCode: item.employeeCode,
              status: item.employmentStatus,
              employmentStatus: item.employmentStatus,
            },
          ],
          total: 1,
          page: 1,
          pageSize,
        });
      }
      const item = await prisma.employee.findUnique({
        where: { id: user.employeeId },
        include: { department: true, designation: true, user: { select: { isActive: true, lastLoginAt: true } } },
      });
      return jsonOk({ items: item ? [item] : [], total: item ? 1 : 0, page: 1, pageSize });
    }

    const where: Prisma.EmployeeWhereInput = {
      deletedAt: null,
      // Super Admin accounts stay hidden from employee pickers / directory unless opted in
      ...(includeSuperAdmin
        ? {}
        : { user: { role: { name: { not: "SUPER_ADMIN" } } } }),
      ...(departmentId ? { departmentId: Number(departmentId) } : {}),
      ...(designationId ? { designationId: Number(designationId) } : {}),
      ...(status ? { employmentStatus: status as Prisma.EnumEmploymentStatusFilter["equals"] } : {}),
      ...(q
        ? {
            OR: [
              { firstName: { contains: q } },
              { lastName: { contains: q } },
              { email: { contains: q } },
              { personalEmail: { contains: q } },
              { employeeCode: { contains: q } },
              { department: { name: { contains: q } } },
            ],
          }
        : {}),
    };

    if (lite) {
      const [total, rows] = await Promise.all([
        prisma.employee.count({ where }),
        prisma.employee.findMany({
          where,
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            employmentStatus: true,
            departmentId: true,
          },
          orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      const items = rows.map((e) => ({
        id: e.id,
        firstName: e.firstName,
        lastName: e.lastName,
        fullName: `${e.firstName} ${e.lastName}`.trim(),
        employeeCode: e.employeeCode,
        status: e.employmentStatus,
        employmentStatus: e.employmentStatus,
        departmentId: e.departmentId,
      }));
      return jsonOk({ items, total, page, pageSize });
    }

    const [total, items] = await Promise.all([
      prisma.employee.count({ where }),
      prisma.employee.findMany({
        where,
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          email: true,
          personalEmail: true,
          mobile: true,
          employmentStatus: true,
          joiningDate: true,
          lastWorkingDay: true,
          department: { select: { id: true, name: true } },
          designation: { select: { id: true, name: true } },
          user: { select: { isActive: true, lastLoginAt: true, role: { select: { id: true, name: true } } } },
          reportingManager: { select: { id: true, firstName: true, lastName: true, employeeCode: true } },
          _count: { select: { reportees: true } },
        },
        orderBy: { id: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return jsonOk({ items, total, page, pageSize });
  });
}

const optionalEmail = z
  .union([z.string().trim().email(), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v === "" ? null : v));

const createSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: z.string().email(),
  personalEmail: optionalEmail,
  mobile: z.string().optional(),
  password: z.string().min(8),
  dateOfBirth: z.string().optional().nullable(),
  gender: z.enum(["MALE", "FEMALE", "OTHER", "PREFER_NOT_TO_SAY"]).optional().nullable(),
  currentAddress: z.string().optional().nullable(),
  permanentAddress: z.string().optional().nullable(),
  emergencyContact: z.string().optional().nullable(),
  emergencyPhone: z.string().optional().nullable(),
  joiningDate: z.string(),
  /** Alias for lastWorkingDay (relieving date) */
  relievingDate: z.string().optional().nullable(),
  lastWorkingDay: z.string().optional().nullable(),
  departmentId: z.number().optional().nullable(),
  designationId: z.number().optional().nullable(),
  reportingManagerId: z.number().optional().nullable(),
  employmentType: z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN"]).default("FULL_TIME"),
  employmentStatus: z.enum(["ACTIVE", "INACTIVE", "RESIGNED", "TERMINATED"]).default("ACTIVE"),
  workLocation: z.string().optional().nullable(),
  role: z.enum(["HR_MANAGER", "EMPLOYEE"]).default("EMPLOYEE"),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canManageEmployees(user)) return jsonError("Forbidden", 403);
    if (user.role === "HR_MANAGER") {
      // HR can only create employees, not other HR unless we allow — allow EMPLOYEE only for HR
    }

    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Validation failed", 400, parsed.error.flatten());

    const data = parsed.data;
    if (user.role === "HR_MANAGER" && data.role !== "EMPLOYEE") {
      return jsonError("HR can only create employee accounts.", 403);
    }

    const existing = await prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
    if (existing) return jsonError("Email already exists.", 400);

    const role = await prisma.role.findUniqueOrThrow({ where: { name: data.role } });
    const employeeCode = await generateEmployeeCode();
    const passwordHash = await hashPassword(data.password);
    const year = new Date().getFullYear();

    const result = await prisma.$transaction(async (tx) => {
      const relieving =
        data.relievingDate || data.lastWorkingDay || null;
      // Relieving date on create → employee starts as Inactive (login disabled)
      let employmentStatus = data.employmentStatus || "ACTIVE";
      if (relieving && employmentStatus === "ACTIVE") {
        employmentStatus = "INACTIVE";
      }

      const newUser = await tx.user.create({
        data: {
          email: data.email.toLowerCase(),
          passwordHash,
          roleId: role.id,
          mustChangePassword: true,
          isActive: isActiveEmploymentStatus(employmentStatus),
        },
      });

      const relievingDate = relieving ? new Date(relieving) : null;

      const employee = await tx.employee.create({
        data: {
          employeeCode,
          userId: newUser.id,
          firstName: data.firstName,
          lastName: data.lastName,
          email: data.email.toLowerCase(),
          personalEmail: data.personalEmail
            ? data.personalEmail.toLowerCase()
            : null,
          mobile: data.mobile,
          dateOfBirth: data.dateOfBirth ? new Date(data.dateOfBirth) : null,
          gender: data.gender || null,
          currentAddress: data.currentAddress,
          permanentAddress: data.permanentAddress,
          emergencyContact: data.emergencyContact,
          emergencyPhone: data.emergencyPhone,
          joiningDate: new Date(data.joiningDate),
          lastWorkingDay: relievingDate,
          deactivationDate: relievingDate,
          departmentId: data.departmentId || null,
          designationId: data.designationId || null,
          reportingManagerId: data.reportingManagerId || null,
          employmentType: data.employmentType,
          employmentStatus,
          statusReason: relieving ? "Relieving date set" : null,
          workLocation: data.workLocation,
        },
        include: { department: true, designation: true },
      });

      if (employmentStatus !== "ACTIVE") {
        await tx.employeeStatusHistory.create({
          data: {
            employeeId: employee.id,
            fromStatus: null,
            toStatus: employmentStatus,
            deactivationDate: relievingDate,
            lastWorkingDay: relievingDate,
            reason: relieving ? "Relieving date set" : "Set on employee creation",
            changedByUserId: user.id,
          },
        });
      }

      const leaveTypes = await tx.leaveType.findMany({ where: { isActive: true } });
      if (leaveTypes.length) {
        await tx.leaveBalance.createMany({
          data: leaveTypes.map((lt) => ({
            employeeId: employee.id,
            leaveTypeId: lt.id,
            year,
            allocated: lt.annualAllocation,
            used: 0,
            pending: 0,
            carriedForward: 0,
          })),
        });
      }

      return employee;
    });

    await createAuditLog({
      userId: user.id,
      action: "CREATE_EMPLOYEE",
      entityType: "Employee",
      entityId: String(result.id),
      details: { employeeCode: result.employeeCode },
    });

    return jsonOk(result, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
