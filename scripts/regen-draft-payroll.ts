import { calculateEmployeePayroll } from "../src/lib/payroll";
import { prisma } from "../src/lib/prisma";

async function main() {
  const year = 2026;
  const month = 11;
  const existing = await prisma.payroll.findMany({
    where: { year, month, status: "DRAFT" },
    include: { employee: { select: { employeeCode: true } } },
  });
  console.log("Updating", existing.length, "DRAFT payrolls for", year, month);

  for (const p of existing) {
    const calc = await calculateEmployeePayroll(p.employeeId, year, month);

    await prisma.$transaction(async (tx) => {
      await tx.payroll.update({
        where: { id: p.id },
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
          calculationSnapshot: calc.snapshot as object,
        },
      });

      await tx.payrollEarning.deleteMany({ where: { payrollId: p.id, isManual: false } });
      await tx.payrollDeduction.deleteMany({ where: { payrollId: p.id, isManual: false } });

      const autoEarnings = calc.earnings.filter((e) => !e.isManual);
      if (autoEarnings.length) {
        await tx.payrollEarning.createMany({
          data: autoEarnings.map((e) => ({
            payrollId: p.id,
            category: e.category as any,
            label: e.label,
            amount: e.amount,
            reason: e.reason || null,
            isManual: false,
          })),
        });
      }

      const autoDeductions = calc.deductions.filter((d) => !d.isManual);
      if (autoDeductions.length) {
        await tx.payrollDeduction.createMany({
          data: autoDeductions.map((d) => ({
            payrollId: p.id,
            category: d.category as any,
            label: d.label,
            amount: d.amount,
            reason: d.reason || null,
            isManual: false,
          })),
        });
      }
    });

    console.log(p.employee.employeeCode, "payable", calc.payableDays, "net", calc.netSalary);
  }
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
