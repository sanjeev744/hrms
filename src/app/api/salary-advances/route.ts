import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canManagePayroll } from "@/lib/permissions";
import { money } from "@/lib/payroll";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const employeeId = new URL(request.url).searchParams.get("employeeId");
    const where =
      user.role === "EMPLOYEE"
        ? { employeeId: user.employeeId ?? -1 }
        : employeeId
          ? { employeeId: Number(employeeId) }
          : {};

    if (user.role !== "EMPLOYEE" && !canManagePayroll(user)) {
      return jsonError("Forbidden", 403);
    }

    const items = await prisma.salaryAdvance.findMany({
      where,
      include: {
        employee: {
          select: { employeeCode: true, firstName: true, lastName: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    return jsonOk(items);
  });
}

const schema = z.object({
  employeeId: z.number(),
  amount: z.number().positive(),
  reason: z.string().min(3),
  advanceDate: z.string(),
  recoveryPerMonth: z.number().positive(),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canManagePayroll(user)) return jsonError("Forbidden", 403);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Validation failed", 400, parsed.error.flatten());

    const item = await prisma.salaryAdvance.create({
      data: {
        employeeId: parsed.data.employeeId,
        amount: money(parsed.data.amount),
        remainingAmount: money(parsed.data.amount),
        reason: parsed.data.reason,
        advanceDate: new Date(parsed.data.advanceDate),
        recoveryPerMonth: money(parsed.data.recoveryPerMonth),
        createdById: user.id,
      },
    });
    return jsonOk(item, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
