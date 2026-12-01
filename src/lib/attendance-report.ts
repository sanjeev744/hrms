import { getDay, format, startOfMonth, endOfMonth, eachDayOfInterval, differenceInMinutes } from "date-fns";
import { prisma } from "./prisma";
import { getCompanySettings } from "./settings";
import { getPayrollSettings } from "./payroll";
import { parseTimeOnDate } from "./attendance";
import { fullName, toDateOnly, toDateKey } from "./utils";
import {
  loadSaturdayScheduleContext,
  resolveEmployeeWeeklyOff,
} from "./saturday-schedule";

export type AttendanceSummaryRow = {
  employeeId: string;
  employeeName: string;
  department: string;
  totalCalendarDays: number;
  totalWorkingDays: number;
  presentDays: number;
  absentDays: number;
  sundayHolidays: number;
  saturdayWorkingDays: number;
  saturdayHolidays: number;
  publicHolidays: number;
  totalLeaves: number;
  casualLeaves: number;
  medicalLeaves: number;
  shortLeaves: number;
  halfDayLeaves: number;
  paidLeaves: number;
  unpaidLeaves: number;
  lateArrivals: number;
  earlyDepartures: number;
  totalWorkingHours: number;
  overtimeHours: number;
  payableDays: number;
  halfDays: number;
  weeklyOffs: number;
  wfhDays: number;
  attendancePercentage: number;
};

export type DailyAttendanceRow = {
  employeeId: string;
  employeeName: string;
  department: string;
  date: string;
  dayName: string;
  checkIn: string;
  checkOut: string;
  workingHours: number | string;
  overtimeHours: number | string;
  status: string;
  remarks: string;
};

export type LeaveDetailRow = {
  employeeId: string;
  employeeName: string;
  department: string;
  leaveType: string;
  leaveDate: string;
  duration: string;
  reason: string;
  approvalStatus: string;
};

export type MonthlyAttendanceExportData = {
  month: number;
  year: number;
  summaries: AttendanceSummaryRow[];
  daily: DailyAttendanceRow[];
  leaves: LeaveDetailRow[];
};

function round2(n: number) {
  return Number(n.toFixed(2));
}

function leaveDayValue(dayType: "FULL_DAY" | "HALF_DAY" | "SHORT_LEAVE") {
  if (dayType === "HALF_DAY") return 0.5;
  if (dayType === "SHORT_LEAVE") return 0;
  return 1;
}

function isCasualLeave(code: string, name: string) {
  const c = code.toUpperCase();
  const n = name.toLowerCase();
  return c === "CL" || n.includes("casual");
}

function isMedicalLeave(code: string, name: string) {
  const c = code.toUpperCase();
  const n = name.toLowerCase();
  return c === "ML" || c === "SK" || c === "SL" || n.includes("medical") || n.includes("sick");
}

function formatClock(value: Date | null | undefined) {
  if (!value) return "—";
  return format(value, "HH:mm");
}

function standardDayHours(settings: { office_start_time: string; office_end_time: string }, day: Date) {
  const start = parseTimeOnDate(day, settings.office_start_time);
  const end = parseTimeOnDate(day, settings.office_end_time);
  return Math.max(0, differenceInMinutes(end, start) / 60);
}

function statusLabel(status: string) {
  return status.replace(/_/g, " ");
}

/**
 * Build a detailed monthly attendance export for selected employees.
 * Uses company Saturday/Sunday rules, holidays, approved leaves, and payroll payable-days policy.
 * Leave days take precedence over attendance so leave is not double-deducted as absence.
 */
export async function buildMonthlyAttendanceExport(options: {
  year: number;
  month: number;
  departmentId?: number | null;
  employeeId?: number | null;
}): Promise<MonthlyAttendanceExportData> {
  const { year, month } = options;
  const start = startOfMonth(new Date(year, month - 1, 1));
  const end = endOfMonth(start);
  const days = eachDayOfInterval({ start, end });
  const startKey = toDateOnly(start);
  const endKey = toDateOnly(end);

  const [settings, payrollSettings, employees, holidays] = await Promise.all([
    getCompanySettings(),
    getPayrollSettings(),
    prisma.employee.findMany({
      where: {
        deletedAt: null,
        employmentStatus: "ACTIVE",
        ...(options.employeeId ? { id: options.employeeId } : {}),
        ...(options.departmentId ? { departmentId: options.departmentId } : {}),
      },
      include: { department: true },
      orderBy: { employeeCode: "asc" },
    }),
    prisma.holiday.findMany({
      where: { date: { gte: startKey, lte: endKey } },
    }),
  ]);

  const holidayMap = new Map(
    holidays.map((h) => [toDateKey(h.date), h.name] as const)
  );
  const employeeIds = employees.map((e) => e.id);
  const stdHours = standardDayHours(settings, start);

  const [attendanceRows, leaveRequests, shortLeaves, scheduleCtx] = employeeIds.length
    ? await Promise.all([
        prisma.attendance.findMany({
          where: {
            employeeId: { in: employeeIds },
            date: { gte: startKey, lte: endKey },
          },
        }),
        prisma.leaveRequest.findMany({
          where: {
            employeeId: { in: employeeIds },
            status: "APPROVED",
            startDate: { lte: endKey },
            endDate: { gte: startKey },
          },
          include: { leaveType: true },
        }),
        prisma.shortLeaveRecord.findMany({
          where: {
            employeeId: { in: employeeIds },
            status: { in: ["APPROVED", "AUTO"] },
            date: { gte: startKey, lte: endKey },
          },
        }),
        loadSaturdayScheduleContext(employeeIds, start, end),
      ])
    : [[], [], [], await loadSaturdayScheduleContext([], start, end)];

  const attendanceByEmp = new Map<number, Map<string, (typeof attendanceRows)[number]>>();
  const companyAttendanceDates = new Set<string>();
  const companyWorkingDates = new Set<string>();
  for (const row of attendanceRows) {
    const key = toDateKey(row.date);
    companyAttendanceDates.add(key);
    if (row.status === "HOLIDAY" && !holidayMap.has(key)) {
      holidayMap.set(key, "Public Holiday");
    }
    if (
      row.status === "PRESENT" ||
      row.status === "LATE" ||
      row.status === "HALF_DAY" ||
      row.status === "WORK_FROM_HOME" ||
      row.status === "SHORT_LEAVE" ||
      row.status === "ABSENT"
    ) {
      companyWorkingDates.add(key);
    }
    let map = attendanceByEmp.get(row.employeeId);
    if (!map) {
      map = new Map();
      attendanceByEmp.set(row.employeeId, map);
    }
    map.set(key, row);
  }

  const leavesByEmp = new Map<number, typeof leaveRequests>();
  for (const leave of leaveRequests) {
    const list = leavesByEmp.get(leave.employeeId) || [];
    list.push(leave);
    leavesByEmp.set(leave.employeeId, list);
  }

  const shortByEmp = new Map<number, Set<string>>();
  for (const sl of shortLeaves) {
    const set = shortByEmp.get(sl.employeeId) || new Set<string>();
    set.add(toDateKey(sl.date));
    shortByEmp.set(sl.employeeId, set);
  }

  const summaries: AttendanceSummaryRow[] = [];
  const daily: DailyAttendanceRow[] = [];
  const leaveDetails: LeaveDetailRow[] = [];

  for (const emp of employees) {
    const empName = fullName(emp.firstName, emp.lastName);
    const dept = emp.department?.name || "—";
    const attMap = attendanceByEmp.get(emp.id) || new Map();
    const empLeaves = leavesByEmp.get(emp.id) || [];
    const shortSet = shortByEmp.get(emp.id) || new Set<string>();

    let workingDays = 0;
    let presentDays = 0;
    let absentDays = 0;
    let halfDays = 0;
    let lateArrivals = 0;
    let earlyDepartures = 0;
    let publicHolidays = 0;
    let weeklyOffs = 0;
    let sundayHolidays = 0;
    let saturdayWorkingDays = 0;
    let saturdayHolidays = 0;
    let totalLeaves = 0;
    let casualLeaves = 0;
    let medicalLeaves = 0;
    let shortLeaveDays = 0;
    let halfDayLeaves = 0;
    let paidLeaves = 0;
    let unpaidLeaves = 0;
    let wfhDays = 0;
    let totalWorkingHours = 0;
    let overtimeHours = 0;

    const leaveCountedDates = new Set<string>();

    for (const day of days) {
      const key = toDateKey(day);
      const dow = getDay(day);
      const isSunday = dow === 0;
      const isSaturday = dow === 6;
      const weekly = resolveEmployeeWeeklyOff(day, emp.id, scheduleCtx);
      const isWeeklyOff = weekly.isWeeklyOff;
      const holidayName = holidayMap.get(key);
      const isHoliday = !!holidayName;

      if (isSunday) sundayHolidays += 1;
      if (isSaturday) {
        if (isWeeklyOff) saturdayHolidays += 1;
        else saturdayWorkingDays += 1;
      }

      const leave = empLeaves.find(
        (l) => key >= toDateKey(l.startDate) && key <= toDateKey(l.endDate)
      );
      const record = attMap.get(key);

      // Calendar classification first
      if (isWeeklyOff) {
        weeklyOffs += 1;
        daily.push({
          employeeId: emp.employeeCode,
          employeeName: empName,
          department: dept,
          date: key,
          dayName: format(day, "EEEE"),
          checkIn: "—",
          checkOut: "—",
          workingHours: "—",
          overtimeHours: "—",
          status: isHoliday ? `WEEKLY OFF / ${holidayName}` : "WEEKLY OFF",
          remarks: isHoliday ? holidayName || "" : "",
        });
        continue;
      }

      if (isHoliday) {
        publicHolidays += 1;
        daily.push({
          employeeId: emp.employeeCode,
          employeeName: empName,
          department: dept,
          date: key,
          dayName: format(day, "EEEE"),
          checkIn: "—",
          checkOut: "—",
          workingHours: "—",
          overtimeHours: "—",
          status: "HOLIDAY",
          remarks: holidayName || "",
        });
        continue;
      }

      // Future dates: not absent and not payable yet
      if (key > toDateKey(new Date())) {
        daily.push({
          employeeId: emp.employeeCode,
          employeeName: empName,
          department: dept,
          date: key,
          dayName: format(day, "EEEE"),
          checkIn: "—",
          checkOut: "—",
          workingHours: "—",
          overtimeHours: "—",
          status: "—",
          remarks: "Future date",
        });
        continue;
      }

      workingDays += 1;

      // Approved leave takes precedence — avoid double absence deduction
      if (leave) {
        const dayValue = leaveDayValue(leave.dayType);
        leaveCountedDates.add(key);

        if (leave.dayType === "SHORT_LEAVE") {
          shortLeaveDays += 1;
        } else if (leave.dayType === "HALF_DAY") {
          halfDayLeaves += 0.5;
          totalLeaves += 0.5;
          // Approved leave is always paid
          paidLeaves += 0.5;
          if (isCasualLeave(leave.leaveType.code, leave.leaveType.name)) casualLeaves += 0.5;
          if (isMedicalLeave(leave.leaveType.code, leave.leaveType.name)) medicalLeaves += 0.5;

          // Other half: punched = half present; else unpaid absence
          if (record && record.status !== "ABSENT" && record.status !== "ON_LEAVE") {
            halfDays += 1;
            if (record.isLate || record.status === "LATE") lateArrivals += 1;
            if (record.isEarlyDeparture) earlyDepartures += 1;
            if (record.totalHours) {
              const hrs = Number(record.totalHours);
              totalWorkingHours += hrs;
              overtimeHours += Math.max(0, hrs - stdHours / 2);
            }
          } else {
            absentDays += 0.5;
          }
        } else {
          totalLeaves += dayValue;
          // Approved leave is always paid (overrides imported ABSENT)
          paidLeaves += dayValue;
          if (isCasualLeave(leave.leaveType.code, leave.leaveType.name)) casualLeaves += dayValue;
          if (isMedicalLeave(leave.leaveType.code, leave.leaveType.name)) medicalLeaves += dayValue;
        }

        const hours = record?.totalHours ? Number(record.totalHours) : null;
        daily.push({
          employeeId: emp.employeeCode,
          employeeName: empName,
          department: dept,
          date: key,
          dayName: format(day, "EEEE"),
          checkIn: formatClock(record?.checkIn),
          checkOut: formatClock(record?.checkOut),
          workingHours: hours != null ? round2(hours) : "—",
          overtimeHours:
            hours != null
              ? round2(Math.max(0, hours - (leave.dayType === "HALF_DAY" ? stdHours / 2 : 0)))
              : "—",
          status:
            leave.dayType === "HALF_DAY"
              ? `HALF DAY LEAVE (${leave.leaveType.code})`
              : leave.dayType === "SHORT_LEAVE"
                ? `SHORT LEAVE (${leave.leaveType.code})`
                : `ON LEAVE (${leave.leaveType.code})`,
          remarks: leave.reason || "",
        });
        continue;
      }

      const hasShortLeave = shortSet.has(key) || record?.status === "SHORT_LEAVE";

      if (record?.status === "HOLIDAY") {
        publicHolidays += 1;
        workingDays -= 1;
        daily.push({
          employeeId: emp.employeeCode,
          employeeName: empName,
          department: dept,
          date: key,
          dayName: format(day, "EEEE"),
          checkIn: "—",
          checkOut: "—",
          workingHours: "—",
          overtimeHours: "—",
          status: "HOLIDAY",
          remarks: record.notes || "",
        });
        continue;
      }

      if (record?.status === "WEEKLY_OFF") {
        weeklyOffs += 1;
        workingDays -= 1;
        daily.push({
          employeeId: emp.employeeCode,
          employeeName: empName,
          department: dept,
          date: key,
          dayName: format(day, "EEEE"),
          checkIn: "—",
          checkOut: "—",
          workingHours: "—",
          overtimeHours: "—",
          status: "WEEKLY OFF",
          remarks: record.notes || "",
        });
        continue;
      }

      if (!record && !companyAttendanceDates.has(key)) {
        publicHolidays += 1;
        workingDays -= 1;
        daily.push({
          employeeId: emp.employeeCode,
          employeeName: empName,
          department: dept,
          date: key,
          dayName: format(day, "EEEE"),
          checkIn: "—",
          checkOut: "—",
          workingHours: "—",
          overtimeHours: "—",
          status: "HOLIDAY",
          remarks: "Company off (no attendance logged)",
        });
        continue;
      }

      if (!record && !companyWorkingDates.has(key)) {
        publicHolidays += 1;
        workingDays -= 1;
        daily.push({
          employeeId: emp.employeeCode,
          employeeName: empName,
          department: dept,
          date: key,
          dayName: format(day, "EEEE"),
          checkIn: "—",
          checkOut: "—",
          workingHours: "—",
          overtimeHours: "—",
          status: "HOLIDAY",
          remarks: "Company off",
        });
        continue;
      }

      if (record?.status === "ON_LEAVE") {
        totalLeaves += 1;
        paidLeaves += 1;
        daily.push({
          employeeId: emp.employeeCode,
          employeeName: empName,
          department: dept,
          date: key,
          dayName: format(day, "EEEE"),
          checkIn: "—",
          checkOut: "—",
          workingHours: "—",
          overtimeHours: "—",
          status: "ON LEAVE (paid)",
          remarks: record.notes || "",
        });
        continue;
      }

      // Import/manual ABSENT or missing punch on a working day = unpaid
      if (!record || record.status === "ABSENT") {
        if (hasShortLeave) shortLeaveDays += 1;
        absentDays += 1;
        daily.push({
          employeeId: emp.employeeCode,
          employeeName: empName,
          department: dept,
          date: key,
          dayName: format(day, "EEEE"),
          checkIn: formatClock(record?.checkIn),
          checkOut: formatClock(record?.checkOut),
          workingHours: "—",
          overtimeHours: "—",
          status: "ABSENT",
          remarks: record?.notes || "",
        });
        continue;
      }

      const hours = record.totalHours ? Number(record.totalHours) : 0;
      const ot = Math.max(0, hours - stdHours);
      totalWorkingHours += hours;
      overtimeHours += ot;

      if (record.isLate || record.status === "LATE") lateArrivals += 1;
      if (record.isEarlyDeparture) earlyDepartures += 1;
      if (hasShortLeave) shortLeaveDays += 1;

      let dayStatus = statusLabel(record.status);

      if (record.status === "WORK_FROM_HOME") {
        wfhDays += 1;
        presentDays += 1;
      } else if (record.status === "SHORT_LEAVE") {
        presentDays += 1;
      } else if (record.status === "HALF_DAY") {
        halfDays += 1;
        halfDayLeaves += 0.5;
      } else {
        presentDays += 1;
      }

      daily.push({
        employeeId: emp.employeeCode,
        employeeName: empName,
        department: dept,
        date: key,
        dayName: format(day, "EEEE"),
        checkIn: formatClock(record.checkIn),
        checkOut: formatClock(record.checkOut),
        workingHours: round2(hours),
        overtimeHours: round2(ot),
        status: dayStatus,
        remarks: record.notes || "",
      });
    }

    // Leave detail sheet — one row per leave day (or single row for half/short)
    for (const leave of empLeaves) {
      const leaveDays = eachDayOfInterval({
        start: leave.startDate < start ? start : leave.startDate,
        end: leave.endDate > end ? end : leave.endDate,
      });
      for (const day of leaveDays) {
        const key = toDateKey(day);
        if (resolveEmployeeWeeklyOff(day, emp.id, scheduleCtx).isWeeklyOff || holidayMap.has(key))
          continue;
        const duration =
          leave.dayType === "HALF_DAY"
            ? "0.5 day"
            : leave.dayType === "SHORT_LEAVE"
              ? "Short leave"
              : "1 day";
        leaveDetails.push({
          employeeId: emp.employeeCode,
          employeeName: empName,
          department: dept,
          leaveType: `${leave.leaveType.name} (${leave.leaveType.code})`,
          leaveDate: key,
          duration,
          reason: leave.reason || "—",
          approvalStatus: leave.status,
        });
      }
    }

    // Approved/auto short leaves not already covered by LeaveRequest rows
    for (const sl of shortLeaves.filter((s) => s.employeeId === emp.id)) {
      const key = toDateKey(sl.date);
      if (leaveCountedDates.has(key)) continue;
      if (resolveEmployeeWeeklyOff(sl.date, emp.id, scheduleCtx).isWeeklyOff || holidayMap.has(key))
        continue;
      leaveDetails.push({
        employeeId: emp.employeeCode,
        employeeName: empName,
        department: dept,
        leaveType: "Short Leave",
        leaveDate: key,
        duration: `${sl.durationMinutes} mins`,
        reason: sl.reason || "—",
        approvalStatus: sl.status,
      });
    }

    const payableDays = round2(
      presentDays +
        paidLeaves +
        halfDays * (1 - payrollSettings.half_day_deduction_factor) +
        (payrollSettings.holidays_are_paid ? publicHolidays : 0) +
        (payrollSettings.weekly_offs_are_paid ? weeklyOffs : 0)
    );

    const attendancePercentage =
      workingDays > 0
        ? round2(((presentDays + halfDays * 0.5 + paidLeaves) / workingDays) * 100)
        : 0;

    summaries.push({
      employeeId: emp.employeeCode,
      employeeName: empName,
      department: dept,
      totalCalendarDays: days.length,
      totalWorkingDays: workingDays,
      presentDays,
      absentDays,
      sundayHolidays,
      saturdayWorkingDays,
      saturdayHolidays,
      publicHolidays,
      totalLeaves: round2(totalLeaves),
      casualLeaves: round2(casualLeaves),
      medicalLeaves: round2(medicalLeaves),
      shortLeaves: shortLeaveDays,
      halfDayLeaves: round2(halfDayLeaves),
      paidLeaves: round2(paidLeaves),
      unpaidLeaves: round2(unpaidLeaves),
      lateArrivals,
      earlyDepartures,
      totalWorkingHours: round2(totalWorkingHours),
      overtimeHours: round2(overtimeHours),
      payableDays,
      halfDays,
      weeklyOffs,
      wfhDays,
      attendancePercentage,
    });
  }

  return { month, year, summaries, daily, leaves: leaveDetails };
}
