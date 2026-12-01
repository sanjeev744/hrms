import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { calculateWorkHours, determineLateAndEarly } from "@/lib/attendance";
import { parseDateInput, toDateOnly } from "@/lib/utils";
import { createAuditLog } from "@/lib/audit";
import { startOfMonth, endOfMonth } from "date-fns";

const manualSchema = z
  .object({
    employeeId: z.number().int().optional(),
    employeeIds: z.array(z.number().int()).min(1).optional(),
    date: z.string(),
    checkIn: z.string().optional().nullable(),
    checkOut: z.string().optional().nullable(),
    status: z
      .enum([
        "PRESENT",
        "ABSENT",
        "HALF_DAY",
        "LATE",
        "ON_LEAVE",
        "SHORT_LEAVE",
        "WORK_FROM_HOME",
        "HOLIDAY",
        "WEEKLY_OFF",
      ])
      .optional(),
    notes: z.string().optional().nullable(),
    reason: z.string().min(1, "Reason is required for manual adjustments"),
  })
  .refine((d) => Boolean(d.employeeId) || (d.employeeIds && d.employeeIds.length > 0), {
    message: "Select at least one employee",
    path: ["employeeIds"],
  });

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const view = searchParams.get("view") || "daily";
    const dateStr = searchParams.get("date");
    const month = parseInt(searchParams.get("month") || String(new Date().getMonth() + 1), 10);
    const year = parseInt(searchParams.get("year") || String(new Date().getFullYear()), 10);
    const employeeIdParam = searchParams.get("employeeId");
    const departmentId = searchParams.get("departmentId");
    const status = searchParams.get("status");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const lite =
      searchParams.get("lite") === "1" || searchParams.get("lite") === "true";
    // Monthly list must return the full month; daily list stays paginated.
    const pageSizeMax = view === "monthly" ? 5000 : 100;
    const defaultSize = view === "monthly" ? 5000 : 50;
    const pageSize = Math.min(
      pageSizeMax,
      Math.max(1, parseInt(searchParams.get("pageSize") || String(defaultSize), 10))
    );

    const where: Prisma.AttendanceWhereInput = {};

    if (user.role === "EMPLOYEE") {
      if (!user.employeeId) return jsonError("No employee profile", 400);
      where.employeeId = user.employeeId;
    } else if (employeeIdParam) {
      where.employeeId = parseInt(employeeIdParam, 10);
    }

    if (departmentId && user.role !== "EMPLOYEE") {
      where.employee = { departmentId: parseInt(departmentId, 10), deletedAt: null };
    }

    if (status) where.status = status as Prisma.EnumAttendanceStatusFilter["equals"];

    if (view === "monthly") {
      const start = toDateOnly(startOfMonth(new Date(year, month - 1, 1)));
      const end = toDateOnly(endOfMonth(new Date(year, month - 1, 1)));
      where.date = { gte: start, lte: end };
    } else {
      const d = dateStr ? parseDateInput(dateStr) : toDateOnly(new Date());
      where.date = d;
    }

    const include = {
      employee: {
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          department: { select: { id: true, name: true } },
        },
      },
      ...(lite
        ? {}
        : {
            adjustments: {
              orderBy: { createdAt: "desc" as const },
              take: 5,
              include: { adjustedBy: { select: { id: true, email: true } } },
            },
          }),
    };

    const total = await prisma.attendance.count({ where });

    if (view === "monthly") {
      // Return the complete month in date order (paginate only if > 5000 rows).
      const items = await prisma.attendance.findMany({
        where,
        include,
        orderBy: [{ date: "desc" }, { employeeId: "asc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return jsonOk({
        items,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      });
    }

    const items = await prisma.attendance.findMany({
      where,
      include,
      orderBy: [{ date: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    return jsonOk({
      items,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    });
  });
}

async function upsertOneManual(params: {
  userId: number;
  employeeId: number;
  date: Date;
  dateStr: string;
  checkIn: Date | null;
  checkOut: Date | null;
  status?: z.infer<typeof manualSchema>["status"];
  notes: string | null;
  reason: string;
  totalHours: number | null;
  isLate: boolean;
  isEarlyDeparture: boolean;
}) {
  const {
    userId,
    employeeId,
    date,
    dateStr,
    checkIn,
    checkOut,
    notes,
    reason,
    totalHours,
    isLate,
    isEarlyDeparture,
  } = params;

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
  });
  if (!employee) {
    return { ok: false as const, employeeId, error: "Employee not found" };
  }
  if (employee.employmentStatus !== "ACTIVE") {
    return {
      ok: false as const,
      employeeId,
      error: `Cannot mark attendance for ${employee.employmentStatus.replaceAll("_", " ").toLowerCase()} employees`,
    };
  }

  let status = params.status;
  if (!status) {
    if (!checkIn && !checkOut) status = "ABSENT";
    else if (totalHours !== null && totalHours < 4) status = "HALF_DAY";
    else if (isLate) status = "LATE";
    else status = "PRESENT";
  }

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.attendance.findUnique({
      where: {
        employeeId_date: { employeeId, date },
      },
    });

    const newData = {
      checkIn,
      checkOut,
      totalHours,
      status: status!,
      isLate,
      isEarlyDeparture,
      notes: notes ?? null,
    };

    if (existing) {
      const previousData = {
        checkIn: existing.checkIn,
        checkOut: existing.checkOut,
        totalHours: existing.totalHours,
        status: existing.status,
        isLate: existing.isLate,
        isEarlyDeparture: existing.isEarlyDeparture,
        notes: existing.notes,
      };

      const updated = await tx.attendance.update({
        where: { id: existing.id },
        data: newData,
      });

      await tx.attendanceAdjustment.create({
        data: {
          attendanceId: existing.id,
          adjustedById: userId,
          previousData,
          newData,
          reason,
        },
      });

      return updated;
    }

    const created = await tx.attendance.create({
      data: {
        employeeId,
        date,
        ...newData,
      },
    });

    await tx.attendanceAdjustment.create({
      data: {
        attendanceId: created.id,
        adjustedById: userId,
        previousData: {},
        newData,
        reason,
      },
    });

    return created;
  });

  await createAuditLog({
    userId,
    action: "MANUAL_ATTENDANCE",
    entityType: "Attendance",
    entityId: String(result.id),
    details: { employeeId, date: dateStr, reason },
  });

  return { ok: true as const, employeeId, attendance: result };
}

async function upsertManual(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = manualSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const data = parsed.data;
    const employeeIds = Array.from(
      new Set(
        [
          ...(data.employeeIds || []),
          ...(data.employeeId ? [data.employeeId] : []),
        ].filter((id) => Number.isFinite(id) && id > 0)
      )
    );
    if (!employeeIds.length) {
      return jsonError("Select at least one employee", 400);
    }

    const date = parseDateInput(data.date);
    const checkIn = data.checkIn ? new Date(data.checkIn) : null;
    const checkOut = data.checkOut ? new Date(data.checkOut) : null;

    let totalHours: number | null = null;
    let isLate = false;
    let isEarlyDeparture = false;
    if (checkIn && checkOut) {
      totalHours = await calculateWorkHours(checkIn, checkOut);
      const flags = await determineLateAndEarly(checkIn, checkOut);
      isLate = flags.isLate;
      isEarlyDeparture = flags.isEarlyDeparture;
    } else if (checkIn) {
      const flags = await determineLateAndEarly(checkIn, null);
      isLate = flags.isLate;
    }

    const results: Array<{ employeeId: number; attendanceId: number }> = [];
    const errors: Array<{ employeeId: number; error: string }> = [];

    for (const employeeId of employeeIds) {
      const outcome = await upsertOneManual({
        userId: user.id,
        employeeId,
        date,
        dateStr: data.date,
        checkIn,
        checkOut,
        status: data.status,
        notes: data.notes ?? null,
        reason: data.reason,
        totalHours,
        isLate,
        isEarlyDeparture,
      });
      if (outcome.ok) {
        results.push({ employeeId, attendanceId: outcome.attendance.id });
      } else {
        errors.push({ employeeId, error: outcome.error });
      }
    }

    if (!results.length) {
      return jsonError(
        errors[0]?.error || "Failed to mark attendance for selected employees",
        400,
        { errors }
      );
    }

    await createAuditLog({
      userId: user.id,
      action: "MANUAL_ATTENDANCE_BULK",
      entityType: "Attendance",
      entityId: data.date,
      details: {
        date: data.date,
        successCount: results.length,
        errorCount: errors.length,
        employeeIds: results.map((r) => r.employeeId),
        reason: data.reason,
      },
      ipAddress: getClientIp(request),
    });

    return jsonOk({
      successCount: results.length,
      errorCount: errors.length,
      results,
      errors,
      // Back-compat for single-employee clients
      id: results[0]?.attendanceId,
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function POST(request: Request) {
  return upsertManual(request);
}

export async function PUT(request: Request) {
  return upsertManual(request);
}
