import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { parseDateInput, toDateOnly } from "@/lib/utils";
import { createAuditLog } from "@/lib/audit";
import { notifyRoleUsers } from "@/lib/notifications";
import {
  ensureShortLeaveMonthlyAllowance,
  getPolicyRules,
} from "@/lib/leave-policy";

const applySchema = z.object({
  date: z.string(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  durationMinutes: z.number().int().positive().optional(),
  reason: z.string().min(1),
  employeeId: z.number().int().optional(),
});

function combineDateAndTime(date: Date, time?: string): Date | null {
  if (!time) return null;
  const [h, m] = time.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  const d = new Date(date);
  d.setHours(h, m, 0, 0);
  return d;
}

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const employeeIdParam = searchParams.get("employeeId");
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "20", 10)));

    const where: Prisma.ShortLeaveRecordWhereInput = {};

    if (user.role === "EMPLOYEE") {
      if (!user.employeeId) return jsonError("No employee profile", 400);
      where.employeeId = user.employeeId;
    } else if (employeeIdParam) {
      where.employeeId = parseInt(employeeIdParam, 10);
    }

    if (status) where.status = status as Prisma.EnumShortLeaveStatusFilter["equals"];
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = parseDateInput(from);
      if (to) where.date.lte = parseDateInput(to);
    }

    const [total, items] = await Promise.all([
      prisma.shortLeaveRecord.count({ where }),
      prisma.shortLeaveRecord.findMany({
        where,
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
            },
          },
          reviewedBy: { select: { id: true, email: true } },
        },
        orderBy: { date: "desc" },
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
    const body = await request.json();
    const parsed = applySchema.safeParse(body);
    if (!parsed.success) return jsonError("Invalid input", 400, parsed.error.flatten());

    const data = parsed.data;
    let employeeId = user.employeeId;
    if (user.role !== "EMPLOYEE" && data.employeeId) {
      employeeId = data.employeeId;
    }
    if (!employeeId) return jsonError("No employee profile", 400);

    const date = toDateOnly(parseDateInput(data.date));
    const rules = await getPolicyRules();
    const startTime = combineDateAndTime(date, data.startTime);
    const endTime = combineDateAndTime(date, data.endTime);

    let durationMinutes = data.durationMinutes;
    if (!durationMinutes && startTime && endTime) {
      durationMinutes = Math.max(0, Math.round((endTime.getTime() - startTime.getTime()) / 60000));
    }
    if (!durationMinutes || durationMinutes <= 0) {
      return jsonError("durationMinutes or start/end time required", 400);
    }

    const maxMinutes = rules.shortLeave.maxHours * 60;
    if (durationMinutes > maxMinutes && rules.shortLeave.overHoursEqualsHalfDay) {
      return jsonError(
        `Short leave over ${rules.shortLeave.maxHours} hours is treated as half day. Please apply half-day leave instead.`,
        400
      );
    }

    const allowance = await ensureShortLeaveMonthlyAllowance(employeeId, date);
    if (!allowance.allowed) {
      return jsonError(allowance.message || "Monthly short leave allowance exhausted", 400);
    }

    const existing = await prisma.shortLeaveRecord.findFirst({
      where: {
        employeeId,
        date,
        status: { in: ["PENDING", "APPROVED", "AUTO"] },
      },
    });
    if (existing) return jsonError("Short leave already exists for this date", 409);

    const record = await prisma.shortLeaveRecord.create({
      data: {
        employeeId,
        date,
        startTime,
        endTime,
        durationMinutes,
        reason: data.reason,
        status: "PENDING",
        source: "MANUAL",
      },
      include: {
        employee: {
          select: { id: true, firstName: true, lastName: true, employeeCode: true },
        },
      },
    });

    await notifyRoleUsers(["SUPER_ADMIN", "HR_MANAGER"], {
      title: "Short leave request",
      message: `${record.employee.firstName} ${record.employee.lastName} applied for short leave`,
      type: "LEAVE",
      link: `/leaves/short`,
    });

    await createAuditLog({
      userId: user.id,
      action: "APPLY_SHORT_LEAVE",
      entityType: "ShortLeaveRecord",
      entityId: String(record.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(record, 201);
  });
}
