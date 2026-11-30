import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { parseDateInput } from "@/lib/utils";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const employeeIdParam = searchParams.get("employeeId");
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "20", 10)));

    const where: Prisma.LateArrivalRecordWhereInput = {};

    if (user.role === "EMPLOYEE") {
      if (!user.employeeId) return jsonError("No employee profile", 400);
      where.employeeId = user.employeeId;
    } else if (employeeIdParam) {
      where.employeeId = parseInt(employeeIdParam, 10);
    }

    if (from || to) {
      where.date = {};
      if (from) where.date.gte = parseDateInput(from);
      if (to) where.date.lte = parseDateInput(to);
    }

    const [total, items] = await Promise.all([
      prisma.lateArrivalRecord.count({ where }),
      prisma.lateArrivalRecord.findMany({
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
          shortLeave: true,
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
