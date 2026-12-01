import { buildMonthlyAttendanceMatrix } from "../src/lib/attendance-matrix";
import { buildMonthlyAttendanceMatrixWorkbook } from "../src/lib/attendance-matrix-excel";
import { prisma } from "../src/lib/prisma";

async function main() {
  const data = await buildMonthlyAttendanceMatrix({ year: 2026, month: 11 });
  const wb = await buildMonthlyAttendanceMatrixWorkbook(data);
  await wb.xlsx.writeFile("uploads/attendance-matrix-2026-11-test.xlsx");
  const ws = wb.worksheets[0];
  const h = ws.getRow(1);
  const headers: string[] = [];
  for (let c = 1; c <= (ws.columnCount || 0); c++) {
    headers.push(String(h.getCell(c).value || ""));
  }
  console.log("headers tail:", headers.slice(-8));
  console.log("employees:", data.rows.length, "days:", data.days.length);
  const sample =
    data.rows.find((r) => r.dayCodes.includes("WFH") || r.dayCodes.includes("CL")) ||
    data.rows[0];
  console.log(sample.employeeId, {
    cl: sample.totalCasualLeaves,
    ml: sample.totalMedicalLeaves,
    wfh: sample.totalWorkFromHome,
    leave: sample.totalLeaveDays,
    codes: [...new Set(sample.dayCodes)],
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
