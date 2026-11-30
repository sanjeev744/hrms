import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canManagePayroll, canViewPayslip } from "@/lib/permissions";
import { money, writePayrollAudit } from "@/lib/payroll";
import { DeductionCategory, EarningCategory } from "@prisma/client";
import { createNotification } from "@/lib/notifications";

type Ctx = { params: { id: string } };

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = Number(ctx.params.id);
    const payroll = await prisma.payroll.findUnique({
      where: { id },
      include: {
        employee: {
          include: {
            department: true,
            designation: true,
          },
        },
        earnings: true,
        deductions: true,
        payslip: true,
        salary: true,
        auditLogs: { orderBy: { createdAt: "desc" }, take: 20 },
      },
    });
    if (!payroll) return jsonError("Payroll not found", 404);
    if (!canViewPayslip(user, payroll.employeeId)) return jsonError("Forbidden", 403);
    return jsonOk(payroll);
  });
}

const actionSchema = z.object({
  action: z.enum([
    "review",
    "approve",
    "lock",
    "mark_paid",
    "hold",
    "pending",
    "adjust",
  ]),
  remarks: z.string().optional(),
  paymentDate: z.string().optional(),
  paymentReference: z.string().optional(),
  earning: z
    .object({
      category: z.string(),
      label: z.string(),
      amount: z.number().positive(),
      reason: z.string().optional(),
    })
    .optional(),
  deduction: z
    .object({
      category: z.string(),
      label: z.string(),
      amount: z.number().positive(),
      reason: z.string().optional(),
    })
    .optional(),
});

export async function PATCH(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManagePayroll(user)) return jsonError("Forbidden", 403);
    const id = Number(ctx.params.id);
    const payroll = await prisma.payroll.findUnique({
      where: { id },
      include: { earnings: true, deductions: true, employee: true },
    });
    if (!payroll) return jsonError("Payroll not found", 404);

    const parsed = actionSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Validation failed", 400, parsed.error.flatten());
    const { action, remarks, paymentDate, paymentReference, earning, deduction } = parsed.data;

    if (action === "adjust") {
      if (["LOCKED", "PAID"].includes(payroll.status) && user.role !== "SUPER_ADMIN") {
        return jsonError("Payroll is locked. Only Super Admin can adjust.", 403);
      }
      if (!remarks || remarks.trim().length < 3) {
        return jsonError("Adjustment remarks are required.", 400);
      }
      if (!earning && !deduction) {
        return jsonError("Provide an earning or deduction adjustment.", 400);
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (earning) {
          await tx.payrollEarning.create({
            data: {
              payrollId: id,
              category: earning.category as EarningCategory,
              label: earning.label,
              amount: earning.amount,
              reason: earning.reason || remarks,
              isManual: true,
            },
          });
        }
        if (deduction) {
          await tx.payrollDeduction.create({
            data: {
              payrollId: id,
              category: deduction.category as DeductionCategory,
              label: deduction.label,
              amount: deduction.amount,
              reason: deduction.reason || remarks,
              isManual: true,
            },
          });
        }

        const earnings = await tx.payrollEarning.findMany({ where: { payrollId: id } });
        const deductions = await tx.payrollDeduction.findMany({ where: { payrollId: id } });
        const totalEarnings = money(earnings.reduce((s, e) => s + Number(e.amount), 0));
        const totalDeductions = money(deductions.reduce((s, d) => s + Number(d.amount), 0));
        const attendanceCats = [
          "UNPAID_LEAVE",
          "ABSENCE",
          "HALF_DAY",
          "LATE_PENALTY",
          "EARLY_DEPARTURE",
        ];
        const attendanceDeductions = money(
          deductions
            .filter((d) => attendanceCats.includes(d.category))
            .reduce((s, d) => s + Number(d.amount), 0)
        );
        const otherDeductions = money(totalDeductions - attendanceDeductions);

        return tx.payroll.update({
          where: { id },
          data: {
            totalEarnings,
            totalDeductions,
            attendanceDeductions,
            otherDeductions,
            netSalary: money(Math.max(0, totalEarnings - totalDeductions)),
            adjustmentRemarks: remarks,
            status: payroll.status === "APPROVED" || payroll.status === "LOCKED" ? "REVIEWED" : payroll.status,
            lockedAt: null,
          },
          include: { earnings: true, deductions: true },
        });
      });

      await writePayrollAudit(id, user.id, "ADJUST", { remarks, earning, deduction });
      return jsonOk(updated);
    }

    if (action === "review") {
      if (payroll.status !== "DRAFT" && payroll.status !== "ON_HOLD") {
        return jsonError("Only draft/on-hold payroll can be marked reviewed.", 400);
      }
      const updated = await prisma.payroll.update({
        where: { id },
        data: { status: "REVIEWED", adjustmentRemarks: remarks },
      });
      await writePayrollAudit(id, user.id, "REVIEW", { remarks });
      return jsonOk(updated);
    }

    if (action === "approve") {
      if (!["DRAFT", "REVIEWED", "ON_HOLD", "PENDING"].includes(payroll.status)) {
        return jsonError("Payroll cannot be approved in current status.", 400);
      }
      const updated = await prisma.payroll.update({
        where: { id },
        data: {
          status: "APPROVED",
          approvedById: user.id,
          approvedAt: new Date(),
          adjustmentRemarks: remarks,
        },
      });
      await writePayrollAudit(id, user.id, "APPROVE", { remarks });
      await createNotification({
        userId: payroll.employee.userId,
        title: "Payslip approved",
        message: `Your salary for ${payroll.month}/${payroll.year} has been approved.`,
        type: "PAYROLL",
        link: "/my-salary",
      });
      return jsonOk(updated);
    }

    if (action === "lock") {
      if (payroll.status !== "APPROVED" && payroll.status !== "PAID") {
        return jsonError("Only approved payroll can be locked.", 400);
      }
      const updated = await prisma.payroll.update({
        where: { id },
        data: { status: "LOCKED", lockedAt: new Date() },
      });
      await writePayrollAudit(id, user.id, "LOCK");
      return jsonOk(updated);
    }

    if (action === "mark_paid") {
      if (!["APPROVED", "LOCKED", "PENDING"].includes(payroll.status)) {
        return jsonError("Approve payroll before marking paid.", 400);
      }

      // Apply advance/loan recoveries from this payroll's deductions
      const advanceDeds = await prisma.payrollDeduction.findMany({
        where: { payrollId: id, category: { in: ["SALARY_ADVANCE", "LOAN_INSTALLMENT"] } },
      });

      const updated = await prisma.$transaction(async (tx) => {
        for (const d of advanceDeds) {
          if (d.category === "SALARY_ADVANCE" && d.reason?.includes("#")) {
            const advId = Number(d.reason.replace(/\D/g, ""));
            if (advId) {
              const adv = await tx.salaryAdvance.findUnique({ where: { id: advId } });
              if (adv) {
                const remaining = money(Math.max(0, Number(adv.remainingAmount) - Number(d.amount)));
                await tx.salaryAdvance.update({
                  where: { id: advId },
                  data: {
                    remainingAmount: remaining,
                    status: remaining <= 0 ? "CLOSED" : "ACTIVE",
                  },
                });
              }
            }
          }
          if (d.category === "LOAN_INSTALLMENT" && d.reason?.includes("#")) {
            const loanId = Number(d.reason.replace(/\D/g, ""));
            if (loanId) {
              const loan = await tx.employeeLoan.findUnique({ where: { id: loanId } });
              if (loan) {
                const remaining = money(Math.max(0, Number(loan.remainingAmount) - Number(d.amount)));
                await tx.employeeLoan.update({
                  where: { id: loanId },
                  data: {
                    remainingAmount: remaining,
                    status: remaining <= 0 ? "CLOSED" : "ACTIVE",
                  },
                });
              }
            }
          }
        }

        return tx.payroll.update({
          where: { id },
          data: {
            status: "PAID",
            paymentStatus: "PAID",
            paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
            paymentReference: paymentReference,
            lockedAt: payroll.lockedAt || new Date(),
          },
        });
      });

      await writePayrollAudit(id, user.id, "MARK_PAID", { paymentReference });
      await createNotification({
        userId: payroll.employee.userId,
        title: "Salary paid",
        message: `Your salary for ${payroll.month}/${payroll.year} has been marked as paid.`,
        type: "PAYROLL",
        link: "/my-salary",
      });
      return jsonOk(updated);
    }

    if (action === "hold") {
      const updated = await prisma.payroll.update({
        where: { id },
        data: {
          status: "ON_HOLD",
          paymentStatus: "ON_HOLD",
          adjustmentRemarks: remarks,
        },
      });
      await writePayrollAudit(id, user.id, "HOLD", { remarks });
      return jsonOk(updated);
    }

    if (action === "pending") {
      const updated = await prisma.payroll.update({
        where: { id },
        data: { paymentStatus: "PENDING", status: payroll.status === "PAID" ? "APPROVED" : payroll.status },
      });
      await writePayrollAudit(id, user.id, "PENDING");
      return jsonOk(updated);
    }

    return jsonError("Unknown action", 400);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
