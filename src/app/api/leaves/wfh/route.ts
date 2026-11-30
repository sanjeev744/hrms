import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { parseDateInput, toDateOnly } from "@/lib/utils";
import { createAuditLog } from "@/lib/audit";
import { notifyRoleUsers } from "@/lib/notifications";

const applySchema = z.object({
  date: z.string(),
  reason: z.string().min(1),
  employeeId: z.number().int().optional(),
});

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const employeeIdParam = searchParams.get("employeeId");
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "20", 10)));

    const where: Prisma.WorkFromHomeRecordWhereInput = {};

    if (user.role === "EMPLOYEE") {
      if (!user.employeeId) return jsonError("No employee profile", 400);
      where.employeeId = user.employeeId;
    } else if (employeeIdParam) {
      where.employeeId = parseInt(employeeIdParam, 10);
    }

    if (status) where.status = status as Prisma.EnumReviewRequestStatusFilter["equals"];
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = parseDateInput(from);
      if (to) where.date.lte = parseDateInput(to);
    }

    const [total, items] = await Promise.all([
      prisma.workFromHomeRecord.count({ where }),
      prisma.workFromHomeRecord.findMany({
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

    let employeeId = user.employeeId;
    if (user.role !== "EMPLOYEE" && parsed.data.employeeId) {
      employeeId = parsed.data.employeeId;
    }
    if (!employeeId) return jsonError("No employee profile", 400);

    const date = toDateOnly(parseDateInput(parsed.data.date));

    try {
      const record = await prisma.workFromHomeRecord.create({
        data: {
          employeeId,
          date,
          reason: parsed.data.reason,
          status: "PENDING",
        },
        include: {
          employee: {
            select: { id: true, firstName: true, lastName: true, employeeCode: true },
          },
        },
      });

      await notifyRoleUsers(["SUPER_ADMIN", "HR_MANAGER"], {
        title: "WFH request",
        message: `${record.employee.firstName} ${record.employee.lastName} requested work from home`,
        type: "LEAVE",
        link: `/leaves/wfh`,
      });

      await createAuditLog({
        userId: user.id,
        action: "APPLY_WFH",
        entityType: "WorkFromHomeRecord",
        entityId: String(record.id),
        ipAddress: getClientIp(request),
      });

      return jsonOk(record, 201);
    } catch {
      return jsonError("WFH request already exists for this date", 409);
    }
  });
}
