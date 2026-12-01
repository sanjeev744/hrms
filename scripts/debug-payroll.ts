import { calculateEmployeePayroll, getPayrollSettings } from "../src/lib/payroll";
import { getMonthlyAttendanceSummary } from "../src/lib/attendance";
import { prisma } from "../src/lib/prisma";

async function main() {
  const settings = await getPayrollSettings();
  console.log("settings", settings);

  const employees = await prisma.employee.findMany({
    where: { employmentStatus: "ACTIVE", deletedAt: null },
    select: { id: true, employeeCode: true, firstName: true, lastName: true },
    orderBy: { employeeCode: "asc" },
  });

  const year = 2026;
  const month = 11;

  for (const emp of employees) {
    const salaries = await prisma.employeeSalary.findMany({
      where: { employeeId: emp.id, status: "ACTIVE" },
      select: { id: true, grossSalary: true, effectiveFrom: true },
    });
    try {
      const summary = await getMonthlyAttendanceSummary(emp.id, year, month);
      const calc = await calculateEmployeePayroll(emp.id, year, month);
      const expectedFromPayable = Number(
        ((calc.payableDays * calc.perDaySalary) - calc.otherDeductions +
          calc.earnings.filter((e) => !["BASIC", "HRA", "ALLOWANCE"].includes(e.category))
            .reduce((s, e) => s + e.amount, 0)
        ).toFixed(2)
      );
      // Rough: attendance-only net if other deductions only non-attendance
      const attendancePay = Number((calc.payableDays * calc.perDaySalary).toFixed(2));
      console.log("\n", emp.employeeCode, {
        salaries: salaries.length,
        summary: {
          cal: summary.totalCalendarDays,
          work: summary.totalWorkingDays,
          present: summary.presentDays,
          absent: summary.absentDays,
          half: summary.halfDays,
          paid: summary.paidLeaves,
          unpaid: summary.unpaidLeaves,
          hol: summary.holidays,
          wo: summary.weeklyOffs,
          wfh: summary.wfhDays,
          late: summary.lateArrivals,
        },
        calc: {
          divisor: calc.salaryDivisor,
          perDay: calc.perDaySalary,
          payable: calc.payableDays,
          gross: calc.grossSalary,
          attDed: calc.attendanceDeductions,
          otherDed: calc.otherDeductions,
          net: calc.netSalary,
          attendancePay,
          netVsAttendancePay: Number((calc.netSalary - (attendancePay - calc.otherDeductions)).toFixed(2)),
        },
        deductions: calc.deductions.map((d) => `${d.category}:${d.amount}`),
      });
    } catch (e) {
      console.log(emp.employeeCode, "ERROR", e instanceof Error ? e.message : e, "salaries", salaries.length);
    }
  }
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
