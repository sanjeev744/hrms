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

    const items = await prisma.employeeLoan.findMany({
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
  principalAmount: z.number().positive(),
  installmentAmount: z.number().positive(),
  interestRate: z.number().min(0).optional().nullable(),
  startDate: z.string(),
  endDate: z.string().optional().nullable(),
  reason: z.string().optional().nullable(),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canManagePayroll(user)) return jsonError("Forbidden", 403);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Validation failed", 400, parsed.error.flatten());

    const item = await prisma.employeeLoan.create({
      data: {
        employeeId: parsed.data.employeeId,
        principalAmount: money(parsed.data.principalAmount),
        remainingAmount: money(parsed.data.principalAmount),
        installmentAmount: money(parsed.data.installmentAmount),
        interestRate: parsed.data.interestRate,
        startDate: new Date(parsed.data.startDate),
        endDate: parsed.data.endDate ? new Date(parsed.data.endDate) : null,
        reason: parsed.data.reason,
        createdById: user.id,
      },
    });
    return jsonOk(item, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
