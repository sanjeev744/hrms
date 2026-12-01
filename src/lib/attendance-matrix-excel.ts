import ExcelJS from "exceljs";
import type {
  AttendanceMatrixCode,
  MatrixDayMeta,
  MonthlyAttendanceMatrixData,
} from "./attendance-matrix";

const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF1E3A5F" },
};

const HEADER_FONT: Partial<ExcelJS.Font> = {
  bold: true,
  color: { argb: "FFFFFFFF" },
  size: 10,
};

/** Column-header fills for special calendar days (matches sample workbook) */
const SUNDAY_HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF64748B" },
};
const WEEKLY_OFF_HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF94A3B8" },
};

const STATUS_FILLS: Record<string, string> = {
  P: "FFBBF7D0",
  CL: "FFBFDBFE",
  ML: "FFFDE68A",
  SL: "FFFED7AA",
  HD: "FFE9D5FF",
  A: "FFFECACA",
  WO: "FFE2E8F0",
  PH: "FFDDD6FE",
  UL: "FFFBCFE8",
  WFH: "FF00B050",
  NA: "FFF8FAFC",
};

/** Match sample file column order exactly */
const SUMMARY_HEADERS = [
  "Total Casual Leaves",
  "Total Medical Leaves",
  "Total Short Leaves",
  "Total Half Days",
  "Total Unpaid Leaves",
  "Work From Home",
  "Total Leave Days",
] as const;

function statusFill(code: AttendanceMatrixCode): ExcelJS.Fill {
  const argb = STATUS_FILLS[code] || "FFF1F5F9";
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

function headerFillForDay(day: MatrixDayMeta): ExcelJS.Fill {
  if (day.isSunday) return SUNDAY_HEADER_FILL;
  if (day.isWeeklyOff) return WEEKLY_OFF_HEADER_FILL;
  return HEADER_FILL;
}

function thinBorder(): Partial<ExcelJS.Borders> {
  const edge: Partial<ExcelJS.Border> = { style: "thin", color: { argb: "FFCBD5E1" } };
  return { top: edge, left: edge, bottom: edge, right: edge };
}

export async function buildMonthlyAttendanceMatrixWorkbook(data: MonthlyAttendanceMatrixData) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "HRMS";
  workbook.created = new Date();

  const monthName = formatMonthName(data.month);
  const sheet = workbook.addWorksheet(`Attendance ${monthName} ${data.year}`, {
    views: [{ state: "frozen", xSplit: 2, ySplit: 1, topLeftCell: "C2" }],
  });

  const headers: string[] = [
    "Employee ID",
    "Name",
    ...data.days.map((d) => d.label),
    ...SUMMARY_HEADERS,
  ];

  const headerRow = sheet.addRow(headers);
  headerRow.height = 32;
  headerRow.eachCell((cell, colNumber) => {
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = thinBorder();

    if (colNumber <= 2) {
      cell.fill = HEADER_FILL;
    } else if (colNumber <= 2 + data.days.length) {
      const day = data.days[colNumber - 3];
      cell.fill = headerFillForDay(day);
      if (day.isPublicHoliday && day.holidayName) {
        cell.note = day.holidayName;
      }
    } else {
      cell.fill = HEADER_FILL;
    }
  });

  sheet.getColumn(1).width = 14;
  sheet.getColumn(2).width = 22;
  for (let i = 0; i < data.days.length; i++) {
    sheet.getColumn(3 + i).width = 8;
  }
  for (let i = 0; i < SUMMARY_HEADERS.length; i++) {
    sheet.getColumn(3 + data.days.length + i).width = 14;
  }

  for (const row of data.rows) {
    const values: (string | number)[] = [
      row.employeeId,
      row.employeeName,
      ...row.dayCodes,
      row.totalCasualLeaves,
      row.totalMedicalLeaves,
      row.totalShortLeaves,
      row.totalHalfDays,
      row.totalUnpaidLeaves,
      row.totalWorkFromHome,
      row.totalLeaveDays,
    ];

    const excelRow = sheet.addRow(values);
    excelRow.height = 18;

    excelRow.eachCell((cell, colNumber) => {
      cell.border = thinBorder();
      cell.alignment = { vertical: "middle", horizontal: colNumber <= 2 ? "left" : "center" };

      if (colNumber >= 3 && colNumber <= 2 + data.days.length) {
        const code = String(cell.value || "");
        cell.fill = statusFill(code);
        cell.font = {
          bold: true,
          size: 10,
          color: code === "WFH" ? { argb: "FFFFFFFF" } : undefined,
        };
      }

      if (colNumber > 2 + data.days.length) {
        cell.alignment = { vertical: "middle", horizontal: "center" };
      }
    });
  }

  if (data.rows.length) {
    sheet.addRow([]);
    const legendTitle = sheet.addRow(["Legend"]);
    legendTitle.getCell(1).font = { bold: true, size: 11 };

    const legendItems: Array<[string, string]> = [
      ["P", "Present"],
      ["CL", "Casual Leave"],
      ["ML", "Medical Leave"],
      ["SL", "Short Leave"],
      ["HD", "Half Day"],
      ["A", "Absent"],
      ["WO", "Week Off"],
      ["PH", "Public Holiday"],
      ["UL", "Unpaid Leave"],
      ["WFH", "Work From Home"],
    ];

    const legendRow = sheet.addRow([
      "",
      "",
      ...legendItems.map(([code, label]) => `${code} = ${label}`),
    ]);
    legendRow.eachCell((cell, colNumber) => {
      if (colNumber >= 3 && colNumber < 3 + legendItems.length) {
        const code = legendItems[colNumber - 3][0];
        cell.fill = statusFill(code);
        cell.font = {
          size: 9,
          color: code === "WFH" ? { argb: "FFFFFFFF" } : undefined,
        };
        cell.alignment = { horizontal: "left", vertical: "middle" };
      }
    });
  }

  const lastDataRow = 1 + data.rows.length;
  const lastCol = 2 + data.days.length + SUMMARY_HEADERS.length;
  if (data.rows.length) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: lastDataRow, column: lastCol },
    };
  }

  return workbook;
}

function formatMonthName(month: number) {
  return (
    [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ][month - 1] || String(month)
  );
}
