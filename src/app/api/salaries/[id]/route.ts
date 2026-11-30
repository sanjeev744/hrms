import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canManagePayroll, canViewPayslip } from "@/lib/permissions";
import { maskBankAccount, money } from "@/lib/payroll";
import { createAuditLog } from "@/lib/audit";

type Ctx = { params: { id: string } };

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = Number(ctx.params.id);
    const salary = await prisma.employeeSalary.findUnique({
      where: { id },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            userId: true,
            department: { select: { name: true } },
            designation: { select: { name: true } },
          },
        },
        revisions: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!salary) return jsonError("Salary not found", 404);
    if (!canViewPayslip(user, salary.employeeId)) return jsonError("Forbidden", 403);

    const includeFullBank = canManagePayroll(user);
    return jsonOk({
      ...salary,
      bankAccountNo: includeFullBank
        ? salary.bankAccountNo
        : maskBankAccount(salary.bankAccountNo),
    });
  });
}

const updateSchema = z.object({
  status: z.enum(["ACTIVE", "ON_HOLD"]).optional(),
  paymentMethod: z.enum(["BANK_TRANSFER", "CHEQUE", "CASH", "UPI"]).optional(),
  bankName: z.string().optional().nullable(),
  bankAccountNo: z.string().optional().nullable(),
  bankIfsc: z.string().optional().nullable(),
  bankAccountName: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  basicSalary: z.number().positive().optional(),
  hra: z.number().min(0).optional(),
  otherAllowances: z.number().min(0).optional(),
});

export async function PUT(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManagePayroll(user)) return jsonError("Forbidden", 403);
    const id = Number(ctx.params.id);
    const existing = await prisma.employeeSalary.findUnique({ where: { id } });
    if (!existing) return jsonError("Salary not found", 404);

    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Validation failed", 400, parsed.error.flatten());
    const data = parsed.data;

    const basic = data.basicSalary ?? Number(existing.basicSalary);
    const hra = data.hra ?? Number(existing.hra);
    const other = data.otherAllowances ?? Number(existing.otherAllowances);

    const updated = await prisma.employeeSalary.update({
      where: { id },
      data: {
        status: data.status,
        paymentMethod: data.paymentMethod,
        bankName: data.bankName,
        bankAccountNo: data.bankAccountNo,
        bankIfsc: data.bankIfsc,
        bankAccountName: data.bankAccountName,
        notes: data.notes,
        basicSalary: data.basicSalary,
        hra: data.hra,
        otherAllowances: data.otherAllowances,
        grossSalary:
          data.basicSalary != null || data.hra != null || data.otherAllowances != null
            ? money(basic + hra + other)
            : undefined,
      },
    });

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_SALARY",
      entityType: "EmployeeSalary",
      entityId: String(id),
    });

    return jsonOk({
      ...updated,
      bankAccountNo: maskBankAccount(updated.bankAccountNo),
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
