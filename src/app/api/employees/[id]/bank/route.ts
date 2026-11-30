import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { canManagePayroll } from "@/lib/permissions";
import { maskBankAccount, money } from "@/lib/payroll";
import { createAuditLog } from "@/lib/audit";

type Ctx =
  | { params: Promise<{ id: string }> }
  | { params: { id: string } };

const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;

const bankSchema = z
  .object({
    paymentMethod: z.enum(["BANK_TRANSFER", "CHEQUE", "CASH", "UPI"]).default("BANK_TRANSFER"),
    bankName: z.string().max(150).optional().nullable(),
    bankAccountNo: z.string().max(50).optional().nullable(),
    bankIfsc: z.string().max(20).optional().nullable(),
    bankAccountName: z.string().max(150).optional().nullable(),
    /** Required only when employee has no salary record yet */
    basicSalary: z.number().positive().optional(),
    hra: z.number().min(0).optional(),
    otherAllowances: z.number().min(0).optional(),
    effectiveFrom: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.paymentMethod !== "BANK_TRANSFER") return;
    if (!data.bankAccountName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankAccountName"],
        message: "Account holder name is required for bank transfer",
      });
    }
    if (!data.bankName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankName"],
        message: "Bank name is required for bank transfer",
      });
    }
    if (!data.bankAccountNo?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankAccountNo"],
        message: "Account number is required for bank transfer",
      });
    } else if (!/^\d{9,18}$/.test(data.bankAccountNo.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankAccountNo"],
        message: "Account number must be 9–18 digits",
      });
    }
    const ifsc = data.bankIfsc?.trim()?.toUpperCase() || "";
    if (!ifsc) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankIfsc"],
        message: "IFSC code is required for bank transfer",
      });
    } else if (!ifscRegex.test(ifsc)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankIfsc"],
        message: "Invalid IFSC format (e.g. HDFC0001234)",
      });
    }
  });

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const employeeId = Number(params.id);
    if (!Number.isFinite(employeeId)) return jsonError("Invalid employee id", 400);

    if (user.role === "EMPLOYEE" && user.employeeId !== employeeId) {
      return jsonError("Forbidden", 403);
    }
    if (user.role !== "EMPLOYEE" && !canManagePayroll(user)) {
      return jsonError("Forbidden", 403);
    }

    const salary = await prisma.employeeSalary.findFirst({
      where: { employeeId, status: "ACTIVE" },
      orderBy: { effectiveFrom: "desc" },
    });

    if (!salary) {
      return jsonOk({
        salaryId: null,
        paymentMethod: "BANK_TRANSFER",
        bankName: null,
        bankAccountNo: null,
        bankIfsc: null,
        bankAccountName: null,
      });
    }

    const full = canManagePayroll(user);
    return jsonOk({
      salaryId: salary.id,
      paymentMethod: salary.paymentMethod,
      bankName: salary.bankName,
      bankAccountNo: full ? salary.bankAccountNo : maskBankAccount(salary.bankAccountNo),
      bankIfsc: salary.bankIfsc,
      bankAccountName: salary.bankAccountName,
      basicSalary: salary.basicSalary,
      hra: salary.hra,
      otherAllowances: salary.otherAllowances,
      grossSalary: salary.grossSalary,
      effectiveFrom: salary.effectiveFrom,
      status: salary.status,
    });
  });
}

export async function PUT(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManagePayroll(user)) return jsonError("Forbidden", 403);

    const params = await Promise.resolve(ctx.params);
    const employeeId = Number(params.id);
    if (!Number.isFinite(employeeId)) return jsonError("Invalid employee id", 400);

    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, deletedAt: null },
    });
    if (!employee) return jsonError("Employee not found", 404);

    const parsed = bankSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Validation failed", 400, parsed.error.flatten());
    const data = parsed.data;

    const existing = await prisma.employeeSalary.findFirst({
      where: { employeeId, status: "ACTIVE" },
      orderBy: { effectiveFrom: "desc" },
    });

    let salary;
    if (existing) {
      salary = await prisma.employeeSalary.update({
        where: { id: existing.id },
        data: {
          paymentMethod: data.paymentMethod,
          bankName: data.bankName?.trim() || null,
          bankAccountNo: data.bankAccountNo?.trim() || null,
          bankIfsc: data.bankIfsc?.trim()?.toUpperCase() || null,
          bankAccountName: data.bankAccountName?.trim() || null,
        },
      });
    } else {
      const basic = data.basicSalary;
      if (!basic || basic <= 0) {
        return jsonError(
          "No salary configured yet. Enter a basic salary along with bank details.",
          400
        );
      }
      const hra = data.hra ?? 0;
      const other = data.otherAllowances ?? 0;
      const gross = money(basic + hra + other);
      const effectiveFrom = data.effectiveFrom
        ? new Date(data.effectiveFrom)
        : employee.joiningDate || new Date();

      salary = await prisma.employeeSalary.create({
        data: {
          employeeId,
          basicSalary: basic,
          hra,
          otherAllowances: other,
          grossSalary: gross,
          effectiveFrom,
          paymentMethod: data.paymentMethod,
          bankName: data.bankName?.trim() || null,
          bankAccountNo: data.bankAccountNo?.trim() || null,
          bankIfsc: data.bankIfsc?.trim()?.toUpperCase() || null,
          bankAccountName: data.bankAccountName?.trim() || null,
          status: "ACTIVE",
          notes: "Created with bank details from employee profile",
        },
      });
    }

    await createAuditLog({
      userId: user.id,
      action: existing ? "UPDATE_EMPLOYEE_BANK" : "CREATE_EMPLOYEE_BANK_SALARY",
      entityType: "EmployeeSalary",
      entityId: String(salary.id),
      details: {
        employeeId,
        bankName: salary.bankName,
        bankIfsc: salary.bankIfsc,
        hasAccount: Boolean(salary.bankAccountNo),
      },
      ipAddress: getClientIp(request),
    });

    return jsonOk({
      salaryId: salary.id,
      paymentMethod: salary.paymentMethod,
      bankName: salary.bankName,
      bankAccountNo: salary.bankAccountNo,
      bankIfsc: salary.bankIfsc,
      bankAccountName: salary.bankAccountName,
      basicSalary: salary.basicSalary,
      status: salary.status,
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
