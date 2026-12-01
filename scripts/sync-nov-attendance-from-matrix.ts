/**
 * Sync Nov 2026 attendance (+ holiday master) from the authoritative matrix Excel
 * so payroll matches paid leave / PH / present (not false LOP).
 */
import ExcelJS from "exceljs";
import { AttendanceStatus } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { toDateOnly } from "../src/lib/utils";

const MATRIX_PATH = "E:/ekrocx/Downloads/attendance-matrix-2026-11.xlsx";

function mapCode(code: string): AttendanceStatus | null {
  switch (code) {
    case "P":
      return "PRESENT";
    case "A":
      return "ABSENT";
    case "PH":
      return "HOLIDAY";
    case "WO":
      return "WEEKLY_OFF";
    case "CL":
    case "ML":
    case "L":
      return "ON_LEAVE";
    case "HD":
      return "HALF_DAY";
    case "WFH":
      return "WORK_FROM_HOME";
    case "SL":
      return "SHORT_LEAVE";
    case "UL":
      return "ABSENT";
    default:
      return null;
  }
}

async function main() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(MATRIX_PATH);
  const ws = wb.worksheets[0];
  const header = ws.getRow(1);
  const dayCols: Array<{ col: number; day: number }> = [];
  header.eachCell((cell, col) => {
    const v = String(cell.value || "");
    const m = v.match(/^(\d{2})\s/);
    if (m) dayCols.push({ col, day: Number(m[1]) });
  });

  const phDates = new Set<string>();
  const employees = await prisma.employee.findMany({
    where: { deletedAt: null },
    select: { id: true, employeeCode: true },
  });
  const byCode = new Map(employees.map((e) => [e.employeeCode, e.id]));

  let upserts = 0;
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const code = String(row.getCell(1).value || "");
    const employeeId = byCode.get(code);
    if (!employeeId) return;

    for (const { col, day } of dayCols) {
      const raw = String(row.getCell(col).value || "")
        .trim()
        .toUpperCase();
      const status = mapCode(raw);
      if (!status) continue;
      const dateKey = `2026-11-${String(day).padStart(2, "0")}`;
      if (raw === "PH") phDates.add(dateKey);

      // fire sequentially in second pass — collect first
      (row as any).__sync = (row as any).__sync || [];
      (row as any).__sync.push({ employeeId, dateKey, status, raw });
    }
  });

  const jobs: Array<{ employeeId: number; dateKey: string; status: AttendanceStatus; raw: string }> =
    [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const list = (row as any).__sync as
      | Array<{ employeeId: number; dateKey: string; status: AttendanceStatus; raw: string }>
      | undefined;
    if (list) jobs.push(...list);
  });

  for (const job of jobs) {
    const date = toDateOnly(new Date(job.dateKey + "T00:00:00"));
    await prisma.attendance.upsert({
      where: { employeeId_date: { employeeId: job.employeeId, date } },
      create: {
        employeeId: job.employeeId,
        date,
        status: job.status,
        notes: `Synced from attendance matrix (${job.raw})`,
        totalHours: job.status === "PRESENT" ? 9 : null,
      },
      update: {
        status: job.status,
        notes: `Synced from attendance matrix (${job.raw})`,
        ...(job.status === "PRESENT"
          ? {}
          : { checkIn: null, checkOut: null, totalHours: null }),
      },
    });
    upserts += 1;
  }

  for (const dateKey of phDates) {
    const date = toDateOnly(new Date(dateKey + "T00:00:00"));
    await prisma.holiday.upsert({
      where: { date },
      create: {
        date,
        name: "Public Holiday",
        description: "Synced from Nov 2026 attendance matrix",
      },
      update: { name: "Public Holiday" },
    });
  }

  console.log("Upserted attendance rows:", upserts);
  console.log("Public holiday dates:", [...phDates].sort());
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
