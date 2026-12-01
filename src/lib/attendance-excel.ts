import ExcelJS from "exceljs";
import type {
  AttendanceSummaryRow,
  DailyAttendanceRow,
  LeaveDetailRow,
  MonthlyAttendanceExportData,
} from "./attendance-report";

const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF1E3A5F" },
};

const HEADER_FONT: Partial<ExcelJS.Font> = {
  bold: true,
  color: { argb: "FFFFFFFF" },
  size: 11,
};

const TOTAL_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFE8EEF5" },
};

function styleHeader(sheet: ExcelJS.Worksheet) {
  const row = sheet.getRow(1);
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  });
  row.height = 28;
}

function applyAutoFilter(sheet: ExcelJS.Worksheet, colCount: number, rowCount: number) {
  if (rowCount < 1) return;
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(rowCount, 1), column: colCount },
  };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
}

function addTotalsRow(
  sheet: ExcelJS.Worksheet,
  values: (string | number)[],
  numericKeys: number[]
) {
  const row = sheet.addRow(values);
  row.font = { bold: true };
  row.eachCell((cell, colNumber) => {
    cell.fill = TOTAL_FILL;
    if (numericKeys.includes(colNumber)) {
      cell.alignment = { horizontal: "right" };
    }
  });
  return row;
}

export async function buildMonthlyAttendanceWorkbook(data: MonthlyAttendanceExportData) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "HRMS";
  workbook.created = new Date();

  // —— Sheet 1: Attendance Summary ——
  const summarySheet = workbook.addWorksheet("Attendance Summary", {
    properties: { defaultColWidth: 14 },
  });

  const summaryColumns: Array<{ header: string; key: keyof AttendanceSummaryRow | "monthLabel"; width: number }> = [
    { header: "Employee ID", key: "employeeId", width: 14 },
    { header: "Employee Name", key: "employeeName", width: 24 },
    { header: "Department", key: "department", width: 18 },
    { header: "Total Calendar Days", key: "totalCalendarDays", width: 16 },
    { header: "Total Working Days", key: "totalWorkingDays", width: 16 },
    { header: "Present Days", key: "presentDays", width: 12 },
    { header: "Absent Days", key: "absentDays", width: 12 },
    { header: "Sunday Holidays", key: "sundayHolidays", width: 14 },
    { header: "Saturday Working Days", key: "saturdayWorkingDays", width: 16 },
    { header: "Saturday Holidays", key: "saturdayHolidays", width: 14 },
    { header: "Public Holidays", key: "publicHolidays", width: 14 },
    { header: "Total Leaves", key: "totalLeaves", width: 12 },
    { header: "Casual Leaves", key: "casualLeaves", width: 12 },
    { header: "Medical Leaves", key: "medicalLeaves", width: 12 },
    { header: "Short Leaves", key: "shortLeaves", width: 12 },
    { header: "Half-Day Leaves", key: "halfDayLeaves", width: 14 },
    { header: "Paid Leaves", key: "paidLeaves", width: 12 },
    { header: "Unpaid Leaves", key: "unpaidLeaves", width: 12 },
    { header: "Late Arrivals", key: "lateArrivals", width: 12 },
    { header: "Early Departures", key: "earlyDepartures", width: 14 },
    { header: "Working Hours", key: "totalWorkingHours", width: 14 },
    { header: "Overtime Hours", key: "overtimeHours", width: 14 },
    { header: "Payable Days", key: "payableDays", width: 12 },
  ];

  summarySheet.columns = summaryColumns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));

  for (const row of data.summaries) {
    summarySheet.addRow(row);
  }

  styleHeader(summarySheet);
  applyAutoFilter(summarySheet, summaryColumns.length, data.summaries.length + 1);

  if (data.summaries.length) {
    const sumKeys: (keyof AttendanceSummaryRow)[] = [
      "totalCalendarDays",
      "totalWorkingDays",
      "presentDays",
      "absentDays",
      "sundayHolidays",
      "saturdayWorkingDays",
      "saturdayHolidays",
      "publicHolidays",
      "totalLeaves",
      "casualLeaves",
      "medicalLeaves",
      "shortLeaves",
      "halfDayLeaves",
      "paidLeaves",
      "unpaidLeaves",
      "lateArrivals",
      "earlyDepartures",
      "totalWorkingHours",
      "overtimeHours",
      "payableDays",
    ];
    const totals: (string | number)[] = ["", "TOTAL", `${data.summaries.length} employee(s)`];
    for (let i = 3; i < summaryColumns.length; i++) {
      const key = summaryColumns[i].key as keyof AttendanceSummaryRow;
      if (sumKeys.includes(key)) {
        const total = data.summaries.reduce((acc, r) => acc + Number(r[key] || 0), 0);
        totals.push(Number(total.toFixed(2)));
      } else {
        totals.push("");
      }
    }
    addTotalsRow(
      summarySheet,
      totals,
      totals.map((_, idx) => idx + 1).filter((c) => c > 3)
    );
  }

  // —— Sheet 2: Daily Attendance ——
  const dailySheet = workbook.addWorksheet("Daily Attendance", {
    properties: { defaultColWidth: 14 },
  });

  const dailyColumns: Array<{ header: string; key: keyof DailyAttendanceRow; width: number }> = [
    { header: "Employee ID", key: "employeeId", width: 14 },
    { header: "Employee Name", key: "employeeName", width: 24 },
    { header: "Department", key: "department", width: 18 },
    { header: "Date", key: "date", width: 12 },
    { header: "Day", key: "dayName", width: 12 },
    { header: "Check In", key: "checkIn", width: 12 },
    { header: "Check Out", key: "checkOut", width: 12 },
    { header: "Working Hours", key: "workingHours", width: 14 },
    { header: "Overtime Hours", key: "overtimeHours", width: 14 },
    { header: "Attendance Status", key: "status", width: 22 },
    { header: "Remarks", key: "remarks", width: 28 },
  ];

  dailySheet.columns = dailyColumns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));

  for (const row of data.daily) {
    dailySheet.addRow(row);
  }

  styleHeader(dailySheet);
  applyAutoFilter(dailySheet, dailyColumns.length, data.daily.length + 1);

  // —— Sheet 3: Leave Details ——
  const leaveSheet = workbook.addWorksheet("Leave Details", {
    properties: { defaultColWidth: 14 },
  });

  const leaveColumns: Array<{ header: string; key: keyof LeaveDetailRow; width: number }> = [
    { header: "Employee ID", key: "employeeId", width: 14 },
    { header: "Employee Name", key: "employeeName", width: 24 },
    { header: "Department", key: "department", width: 18 },
    { header: "Leave Type", key: "leaveType", width: 22 },
    { header: "Leave Date", key: "leaveDate", width: 12 },
    { header: "Duration", key: "duration", width: 14 },
    { header: "Reason", key: "reason", width: 36 },
    { header: "Approval Status", key: "approvalStatus", width: 16 },
  ];

  leaveSheet.columns = leaveColumns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));

  for (const row of data.leaves) {
    leaveSheet.addRow(row);
  }

  styleHeader(leaveSheet);
  applyAutoFilter(leaveSheet, leaveColumns.length, data.leaves.length + 1);

  if (!data.leaves.length) {
    leaveSheet.addRow({
      employeeId: "—",
      employeeName: "No approved leave records for this period",
      department: "",
      leaveType: "",
      leaveDate: "",
      duration: "",
      reason: "",
      approvalStatus: "",
    });
  }

  return workbook;
}
