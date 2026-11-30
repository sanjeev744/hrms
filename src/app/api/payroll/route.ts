import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canManagePayroll, canViewPayslip } from "@/lib/permissions";
import {
  calculateEmployeePayroll,
  writePayrollAudit,
} from "@/lib/payroll";
import { DeductionCategory, EarningCategory, Prisma } from "@prisma/client";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const history =
      searchParams.get("history") === "1" ||
      searchParams.get("history") === "true" ||
      !!searchParams.get("months");
    const monthsParam = Number(searchParams.get("months") || 12);
    const months = Math.min(36, Math.max(1, Number.isFinite(monthsParam) ? monthsParam : 12));
    const year = Number(searchParams.get("year") || new Date().getFullYear());
    const month = Number(searchParams.get("month") || new Date().getMonth() + 1);
    const employeeIdParam = searchParams.get("employeeId");
    const status = searchParams.get("status");
    const departmentId = searchParams.get("departmentId");

    const lite =
      searchParams.get("lite") === "1" || searchParams.get("lite") === "true";

    const payrollInclude = {
      employee: {
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          department: { select: { id: true, name: true } },
          designation: { select: { name: true } },
        },
      },
      // List views only need summary columns; detail endpoints load lines.
      ...(lite
        ? {}
        : {
            earnings: true,
            deductions: true,
            payslip: true,
          }),
    } as const;

    if (history) {
      let targetEmployeeId: number | null = null;
      if (user.role === "EMPLOYEE") {
        targetEmployeeId = user.employeeId ?? null;
        if (!targetEmployeeId) return jsonOk({ items: [], months, history: true });
      } else if (employeeIdParam) {
        targetEmployeeId = Number(employeeIdParam);
        if (!canViewPayslip(user, targetEmployeeId)) return jsonError("Forbidden", 403);
      } else if (!canManagePayroll(user)) {
        return jsonError("Forbidden", 403);
      } else {
        return jsonError("employeeId is required for payroll history", 400);
      }

      const now = new Date();
      const pairs: Array<{ year: number; month: number }> = [];
      for (let i = 0; i < months; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        pairs.push({ year: d.getFullYear(), month: d.getMonth() + 1 });
      }

      const items = await prisma.payroll.findMany({
        where: {
          employeeId: targetEmployeeId!,
          OR: pairs,
          ...(status ? { status: status as Prisma.EnumPayrollStatusFilter["equals"] } : {}),
        },
        include: payrollInclude,
        orderBy: [{ year: "desc" }, { month: "desc" }],
      });

      return jsonOk({ items, months, history: true, employeeId: targetEmployeeId });
    }

    const where: Prisma.PayrollWhereInput = { year, month };
    if (status) where.status = status as Prisma.EnumPayrollStatusFilter["equals"];
    if (departmentId) where.employee = { departmentId: Number(departmentId) };

    if (user.role === "EMPLOYEE") {
      where.employeeId = user.employeeId ?? -1;
    } else if (employeeIdParam) {
      where.employeeId = Number(employeeIdParam);
    } else if (!canManagePayroll(user)) {
      return jsonError("Forbidden", 403);
    }

    const items = await prisma.payroll.findMany({
      where,
      include: payrollInclude,
      orderBy: { employeeId: "asc" },
    });

    return jsonOk({ items, year, month });
  });
}

const generateSchema = z.object({
  year: z.number().int().min(2000),
  month: z.number().int().min(1).max(12),
  employeeIds: z.array(z.number()).optional(),
  departmentId: z.number().optional(),
  forceRecalculate: z.boolean().optional(),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canManagePayroll(user)) return jsonError("Forbidden", 403);
    const parsed = generateSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Validation failed", 400, parsed.error.flatten());

    const { year, month, employeeIds, departmentId, forceRecalculate } = parsed.data;

    const employees = await prisma.employee.findMany({
      where: {
        deletedAt: null,
        employmentStatus: "ACTIVE",
        ...(employeeIds?.length ? { id: { in: employeeIds } } : {}),
        ...(departmentId ? { departmentId } : {}),
        salaries: { some: { status: "ACTIVE" } },
      },
      select: { id: true, employeeCode: true, firstName: true, lastName: true },
    });

    const results = [];
    const errors: Array<{ employeeId: number; error: string }> = [];

    for (const emp of employees) {
      try {
        const existing = await prisma.payroll.findUnique({
          where: { employeeId_year_month: { employeeId: emp.id, year, month } },
        });

        if (existing && ["APPROVED", "LOCKED", "PAID"].includes(existing.status)) {
          if (!forceRecalculate) {
            results.push(existing);
            continue;
          }
          errors.push({
            employeeId: emp.id,
            error: "Payroll is locked/approved. Use adjustment workflow.",
          });
          continue;
        }

        const calc = await calculateEmployeePayroll(emp.id, year, month);

        // Preserve manual lines from draft if recalculating
        let manualEarnings: typeof calc.earnings = [];
        let manualDeductions: typeof calc.deductions = [];
        if (existing) {
          const [me, md] = await Promise.all([
            prisma.payrollEarning.findMany({ where: { payrollId: existing.id, isManual: true } }),
            prisma.payrollDeduction.findMany({
              where: { payrollId: existing.id, isManual: true },
            }),
          ]);
          manualEarnings = me.map((e) => ({
            category: e.category,
            label: e.label,
            amount: Number(e.amount),
            reason: e.reason || undefined,
            isManual: true,
          }));
          manualDeductions = md.map((d) => ({
            category: d.category,
            label: d.label,
            amount: Number(d.amount),
            reason: d.reason || undefined,
            isManual: true,
          }));
          if (manualEarnings.length || manualDeductions.length) {
            Object.assign(
              calc,
              await calculateEmployeePayroll(emp.id, year, month, {
                manualEarnings,
                manualDeductions,
              })
            );
          }
        }

        const payroll = await prisma.$transaction(async (tx) => {
          const row = existing
            ? await tx.payroll.update({
                where: { id: existing.id },
                data: {
                  salaryId: calc.salaryId,
                  totalCalendarDays: calc.totalCalendarDays,
                  totalWorkingDays: calc.totalWorkingDays,
                  payableDays: calc.payableDays,
                  presentDays: calc.presentDays,
                  paidLeaveDays: calc.paidLeaveDays,
                  unpaidLeaveDays: calc.unpaidLeaveDays,
                  halfDays: calc.halfDays,
                  absentDays: calc.absentDays,
                  holidays: calc.holidays,
                  weeklyOffs: calc.weeklyOffs,
                  lateArrivals: calc.lateArrivals,
                  salaryDivisor: calc.salaryDivisor,
                  perDaySalary: calc.perDaySalary,
                  basicSalary: calc.basicSalary,
                  hra: calc.hra,
                  otherAllowances: calc.otherAllowances,
                  grossSalary: calc.grossSalary,
                  attendanceDeductions: calc.attendanceDeductions,
                  otherDeductions: calc.otherDeductions,
                  totalEarnings: calc.totalEarnings,
                  totalDeductions: calc.totalDeductions,
                  netSalary: calc.netSalary,
                  status: "DRAFT",
                  calculationSnapshot: calc.snapshot as object,
                },
              })
            : await tx.payroll.create({
                data: {
                  employeeId: emp.id,
                  salaryId: calc.salaryId,
                  year,
                  month,
                  totalCalendarDays: calc.totalCalendarDays,
                  totalWorkingDays: calc.totalWorkingDays,
                  payableDays: calc.payableDays,
                  presentDays: calc.presentDays,
                  paidLeaveDays: calc.paidLeaveDays,
                  unpaidLeaveDays: calc.unpaidLeaveDays,
                  halfDays: calc.halfDays,
                  absentDays: calc.absentDays,
                  holidays: calc.holidays,
                  weeklyOffs: calc.weeklyOffs,
                  lateArrivals: calc.lateArrivals,
                  salaryDivisor: calc.salaryDivisor,
                  perDaySalary: calc.perDaySalary,
                  basicSalary: calc.basicSalary,
                  hra: calc.hra,
                  otherAllowances: calc.otherAllowances,
                  grossSalary: calc.grossSalary,
                  attendanceDeductions: calc.attendanceDeductions,
                  otherDeductions: calc.otherDeductions,
                  totalEarnings: calc.totalEarnings,
                  totalDeductions: calc.totalDeductions,
                  netSalary: calc.netSalary,
                  status: "DRAFT",
                  paymentStatus: "PENDING",
                  calculationSnapshot: calc.snapshot as object,
                },
              });

          await tx.payrollEarning.deleteMany({ where: { payrollId: row.id } });
          await tx.payrollDeduction.deleteMany({ where: { payrollId: row.id } });

          if (calc.earnings.length) {
            await tx.payrollEarning.createMany({
              data: calc.earnings.map((e) => ({
                payrollId: row.id,
                category: e.category as EarningCategory,
                label: e.label,
                amount: e.amount,
                reason: e.reason,
                isManual: !!e.isManual,
              })),
            });
          }
          if (calc.deductions.length) {
            await tx.payrollDeduction.createMany({
              data: calc.deductions.map((d) => ({
                payrollId: row.id,
                category: d.category as DeductionCategory,
                label: d.label,
                amount: d.amount,
                reason: d.reason,
                isManual: !!d.isManual,
              })),
            });
          }

          return row;
        });

        await writePayrollAudit(payroll.id, user.id, existing ? "RECALCULATE" : "GENERATE", {
          year,
          month,
          netSalary: calc.netSalary,
        });

        results.push(payroll);
      } catch (err) {
        errors.push({
          employeeId: emp.id,
          error: err instanceof Error ? err.message : "Calculation failed",
        });
      }
    }

    return jsonOk({
      generated: results.length,
      errors,
      items: results,
      year,
      month,
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
