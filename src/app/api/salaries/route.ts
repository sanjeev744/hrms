import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canManagePayroll } from "@/lib/permissions";
import { maskBankAccount, money, writePayrollAudit } from "@/lib/payroll";
import { createAuditLog } from "@/lib/audit";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const employeeIdParam = searchParams.get("employeeId");

    if (user.role === "EMPLOYEE") {
      if (!user.employeeId) return jsonOk([]);
      const items = await prisma.employeeSalary.findMany({
        where: { employeeId: user.employeeId },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
              department: { select: { name: true } },
              designation: { select: { name: true } },
            },
          },
          revisions: { orderBy: { createdAt: "desc" }, take: 10 },
        },
        orderBy: { effectiveFrom: "desc" },
      });
      return jsonOk(
        items.map((s) => ({
          ...s,
          bankAccountNo: maskBankAccount(s.bankAccountNo),
        }))
      );
    }

    if (!canManagePayroll(user)) return jsonError("Forbidden", 403);

    const where = employeeIdParam ? { employeeId: Number(employeeIdParam) } : {};
    const items = await prisma.employeeSalary.findMany({
      where,
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            department: { select: { name: true } },
            designation: { select: { name: true } },
            employmentStatus: true,
          },
        },
        revisions: { orderBy: { createdAt: "desc" }, take: 5 },
      },
      orderBy: [{ status: "asc" }, { effectiveFrom: "desc" }],
    });

    const includeFullBank = canManagePayroll(user);
    return jsonOk(
      items.map((s) => ({
        ...s,
        bankAccountNo: includeFullBank
          ? s.bankAccountNo
          : maskBankAccount(s.bankAccountNo),
      }))
    );
  });
}

const schema = z.object({
  employeeId: z.number(),
  basicSalary: z.number().positive(),
  hra: z.number().min(0).default(0),
  otherAllowances: z.number().min(0).default(0),
  effectiveFrom: z.string(),
  paymentMethod: z.enum(["BANK_TRANSFER", "CHEQUE", "CASH", "UPI"]).default("BANK_TRANSFER"),
  bankName: z.string().optional().nullable(),
  bankAccountNo: z.string().optional().nullable(),
  bankIfsc: z.string().optional().nullable(),
  bankAccountName: z.string().optional().nullable(),
  status: z.enum(["ACTIVE", "ON_HOLD"]).default("ACTIVE"),
  notes: z.string().optional().nullable(),
  revisionReason: z.string().optional(),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canManagePayroll(user)) return jsonError("Forbidden", 403);

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Validation failed", 400, parsed.error.flatten());
    const data = parsed.data;
    const gross = money(data.basicSalary + data.hra + data.otherAllowances);

    const employee = await prisma.employee.findFirst({
      where: { id: data.employeeId, deletedAt: null },
    });
    if (!employee) return jsonError("Employee not found", 404);

    const previous = await prisma.employeeSalary.findFirst({
      where: { employeeId: data.employeeId, status: "ACTIVE" },
      orderBy: { effectiveFrom: "desc" },
    });

    const result = await prisma.$transaction(async (tx) => {
      if (previous && data.status === "ACTIVE") {
        await tx.employeeSalary.update({
          where: { id: previous.id },
          data: { status: "ON_HOLD" },
        });
      }

      const salary = await tx.employeeSalary.create({
        data: {
          employeeId: data.employeeId,
          basicSalary: data.basicSalary,
          hra: data.hra,
          otherAllowances: data.otherAllowances,
          grossSalary: gross,
          effectiveFrom: new Date(data.effectiveFrom),
          paymentMethod: data.paymentMethod,
          bankName: data.bankName,
          bankAccountNo: data.bankAccountNo,
          bankIfsc: data.bankIfsc,
          bankAccountName: data.bankAccountName,
          status: data.status,
          notes: data.notes,
        },
        include: {
          employee: {
            select: {
              employeeCode: true,
              firstName: true,
              lastName: true,
              department: { select: { name: true } },
              designation: { select: { name: true } },
            },
          },
        },
      });

      if (previous) {
        await tx.salaryRevision.create({
          data: {
            employeeId: data.employeeId,
            salaryId: salary.id,
            previousBasic: previous.basicSalary,
            previousGross: previous.grossSalary,
            newBasic: data.basicSalary,
            newHra: data.hra,
            newOtherAllowances: data.otherAllowances,
            newGross: gross,
            effectiveFrom: new Date(data.effectiveFrom),
            reason: data.revisionReason || "Salary revision",
            createdById: user.id,
          },
        });
      }

      return salary;
    });

    await createAuditLog({
      userId: user.id,
      action: previous ? "REVISE_SALARY" : "CREATE_SALARY",
      entityType: "EmployeeSalary",
      entityId: String(result.id),
      details: { employeeId: data.employeeId, gross },
    });

    await writePayrollAudit(null, user.id, previous ? "REVISE_SALARY" : "CREATE_SALARY", {
      salaryId: result.id,
      employeeId: data.employeeId,
    });

    return jsonOk(
      {
        ...result,
        bankAccountNo: maskBankAccount(result.bankAccountNo),
      },
      201
    );
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
