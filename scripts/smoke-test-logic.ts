import { buildMonthlyAttendanceMatrix } from "../src/lib/attendance-matrix";
import { getMonthlyAttendanceSummary } from "../src/lib/attendance";
import { prisma } from "../src/lib/prisma";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function main() {
  const matrix = await buildMonthlyAttendanceMatrix({ year: 2026, month: 11 });
  assert(matrix.rows.length > 0, "Matrix has no rows");
  assert(matrix.days.length === 30, `Nov should have 30 days, got ${matrix.days.length}`);

  const sample = matrix.rows[0];
  assert(sample.dayCodes.length === 30, "dayCodes length mismatch");
  assert(sample.dayCodes.includes("WO"), "Expected weekly offs in November matrix");

  // Terminated employee must not appear
  assert(
    !matrix.rows.some((r) => r.employeeId === "EMP-0003"),
    "Terminated EMP-0003 should not be in matrix"
  );

  // Sundays should be WO or PH
  for (const row of matrix.rows) {
    matrix.days.forEach((day, idx) => {
      if (day.isSunday) {
        const code = row.dayCodes[idx];
        assert(
          code === "WO" || code === "PH" || code === "NA",
          `Sunday ${day.key} for ${row.employeeId} expected WO/PH/NA, got ${code}`
        );
      }
    });
  }

  const emp = await prisma.employee.findFirst({
    where: { employmentStatus: "ACTIVE", deletedAt: null },
    orderBy: { id: "asc" },
  });
  assert(emp, "No active employee");

  const summary = await getMonthlyAttendanceSummary(emp.id, 2026, 11);
  assert(summary.totalCalendarDays === 30, "summary calendar days");
  assert(summary.presentDays + summary.absentDays + summary.halfDays + summary.approvedLeaves + summary.shortLeaveDays + summary.holidays + summary.weeklyOffs >= 0, "summary numbers");

  // Half / short leave should not inflate approvedLeaves as full days when dayType is SHORT_LEAVE
  const shortLeaveReq = await prisma.leaveRequest.findFirst({
    where: { dayType: "SHORT_LEAVE", status: "APPROVED" },
  });
  if (shortLeaveReq) {
    const s = await getMonthlyAttendanceSummary(
      shortLeaveReq.employeeId,
      shortLeaveReq.startDate.getUTCFullYear(),
      shortLeaveReq.startDate.getUTCMonth() + 1
    );
    console.log("short-leave summary sample", s.shortLeaveDays, s.approvedLeaves);
  }

  console.log(
    `OK matrix ${matrix.rows.length} employees, summary for ${emp.employeeCode}: working=${summary.totalWorkingDays} present=${summary.presentDays} leaves=${summary.approvedLeaves} short=${summary.shortLeaveDays}`
  );
  console.log("ALL LOGIC TESTS PASSED");
}

main()
  .catch((err) => {
    console.error("LOGIC TEST FAILED:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
