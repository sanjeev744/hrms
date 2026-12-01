import { AttendanceStatus, Prisma } from "@prisma/client";
import { differenceInMinutes, startOfMonth, endOfMonth, eachDayOfInterval } from "date-fns";
import { prisma } from "./prisma";
import { getCompanySettings } from "./settings";
import { toDateOnly, toDateKey } from "./utils";
import {
  loadSaturdayScheduleContext,
  resolveEmployeeWeeklyOff,
} from "./saturday-schedule";

export function parseTimeOnDate(date: Date, hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(date);
  d.setHours(h, m, 0, 0);
  return d;
}

export async function calculateWorkHours(checkIn: Date, checkOut: Date) {
  const minutes = Math.max(0, differenceInMinutes(checkOut, checkIn));
  return Number((minutes / 60).toFixed(2));
}

export async function determineLateAndEarly(checkIn?: Date | null, checkOut?: Date | null) {
  const settings = await getCompanySettings();
  const base = checkIn || checkOut || new Date();
  let isLate = false;
  let isEarlyDeparture = false;

  if (checkIn) {
    const start = parseTimeOnDate(checkIn, settings.office_start_time);
    start.setMinutes(start.getMinutes() + settings.late_after_minutes);
    isLate = checkIn > start;
  }

  if (checkOut) {
    const end = parseTimeOnDate(checkOut, settings.office_end_time);
    end.setMinutes(end.getMinutes() - settings.early_departure_minutes);
    isEarlyDeparture = checkOut < end;
  }

  return { isLate, isEarlyDeparture, settings };
}

export async function isHolidayOrWeeklyOff(date: Date, employeeId?: number | null) {
  const holiday = await prisma.holiday.findFirst({
    where: { date: toDateOnly(date) },
  });

  const ctx = await loadSaturdayScheduleContext(employeeId ? [employeeId] : [], date, date);
  const weekly = resolveEmployeeWeeklyOff(date, employeeId, ctx);

  return {
    weeklyOff: weekly.isWeeklyOff,
    holiday: !!holiday,
    holidayName: holiday?.name,
    saturdayGroup: weekly.group,
    saturdayOverridden: weekly.overridden,
  };
}

function leaveDayValue(dayType: "FULL_DAY" | "HALF_DAY" | "SHORT_LEAVE") {
  if (dayType === "HALF_DAY") return 0.5;
  if (dayType === "SHORT_LEAVE") return 0;
  return 1;
}

function leaveCoversDay(
  leave: { startDate: Date; endDate: Date },
  dayKey: string
) {
  const start = toDateKey(leave.startDate);
  const end = toDateKey(leave.endDate);
  return dayKey >= start && dayKey <= end;
}

export async function getMonthlyAttendanceSummary(employeeId: number, year: number, month: number) {
  const start = startOfMonth(new Date(year, month - 1, 1));
  const end = endOfMonth(start);
  const days = eachDayOfInterval({ start, end });
  const rangeStart = toDateOnly(start);
  const rangeEnd = toDateOnly(end);

  const [records, leaves, holidays, shortLeaves, scheduleCtx, monthAttendanceRows] =
    await Promise.all([
      prisma.attendance.findMany({
        where: {
          employeeId,
          date: { gte: rangeStart, lte: rangeEnd },
        },
      }),
      prisma.leaveRequest.findMany({
        where: {
          employeeId,
          status: "APPROVED",
          startDate: { lte: rangeEnd },
          endDate: { gte: rangeStart },
        },
        include: { leaveType: true },
      }),
      prisma.holiday.findMany({
        where: { date: { gte: rangeStart, lte: rangeEnd } },
      }),
      prisma.shortLeaveRecord.findMany({
        where: {
          employeeId,
          status: { in: ["APPROVED", "AUTO"] },
          date: { gte: rangeStart, lte: rangeEnd },
        },
      }),
      loadSaturdayScheduleContext([employeeId], start, end),
      // Company-wide marks for holiday/off detection and "did anyone work?" checks
      prisma.attendance.findMany({
        where: { date: { gte: rangeStart, lte: rangeEnd } },
        select: { date: true, status: true },
      }),
    ]);

  const holidayDates = new Set(holidays.map((h) => toDateKey(h.date)));
  const companyAttendanceDates = new Set<string>();
  const companyHolidayDates = new Set<string>();
  const companyWorkingDates = new Set<string>(); // someone present/half/wfh/late/absent
  for (const row of monthAttendanceRows) {
    const key = toDateKey(row.date);
    companyAttendanceDates.add(key);
    if (row.status === "HOLIDAY") companyHolidayDates.add(key);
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
  }
  // Attendance-marked public holidays apply company-wide
  for (const key of companyHolidayDates) holidayDates.add(key);

  const attendanceMap = new Map(records.map((r) => [toDateKey(r.date), r]));
  const shortLeaveDates = new Set(shortLeaves.map((s) => toDateKey(s.date)));
  const todayKey = toDateKey(new Date());

  let workingDays = 0;
  let presentDays = 0;
  let absentDays = 0;
  let halfDays = 0;
  let lateArrivals = 0;
  let earlyDepartures = 0;
  let holidaysCount = 0;
  let weeklyOffs = 0;
  let approvedLeaves = 0;
  let paidLeaves = 0;
  let unpaidLeaves = 0;
  let wfhDays = 0;
  let shortLeaveDays = 0;
  let totalWorkingHours = 0;

  for (const day of days) {
    const key = toDateKey(day);
    const isWeeklyOff = resolveEmployeeWeeklyOff(day, employeeId, scheduleCtx).isWeeklyOff;
    const isHoliday = holidayDates.has(key);

    if (isWeeklyOff) {
      weeklyOffs += 1;
      continue;
    }
    if (isHoliday) {
      holidaysCount += 1;
      continue;
    }

    // Future dates are not LOP and not payable yet (payroll usually runs after month end)
    if (key > todayKey) {
      continue;
    }

    workingDays += 1;

    // Prefer full/half leave over short when multiple overlap
    const dayLeaves = leaves.filter((l) => leaveCoversDay(l, key));
    const leave =
      dayLeaves.find((l) => l.dayType === "FULL_DAY") ||
      dayLeaves.find((l) => l.dayType === "HALF_DAY") ||
      dayLeaves.find((l) => l.dayType === "SHORT_LEAVE") ||
      dayLeaves[0];

    // Approved leave always wins over imported/manual ABSENT and is paid
    if (leave && leave.dayType !== "SHORT_LEAVE") {
      const value = leaveDayValue(leave.dayType);
      approvedLeaves += value;
      paidLeaves += value;

      if (leave.dayType === "HALF_DAY") {
        const record = attendanceMap.get(key);
        // Other half: present/half if punched; otherwise unpaid half-day absence
        if (record && record.status !== "ABSENT" && record.status !== "ON_LEAVE") {
          halfDays += 0.5;
          if (record.isLate || record.status === "LATE") lateArrivals += 1;
          if (record.isEarlyDeparture) earlyDepartures += 1;
          if (record.totalHours) totalWorkingHours += Number(record.totalHours);
        } else {
          absentDays += 0.5;
        }
      }
      continue;
    }

    const record = attendanceMap.get(key);
    const hasShortLeave =
      shortLeaveDates.has(key) ||
      record?.status === "SHORT_LEAVE" ||
      leave?.dayType === "SHORT_LEAVE";

    if (hasShortLeave) {
      shortLeaveDays += 1;
      if (!record || record.status === "ABSENT") {
        // Approved short leave without usable attendance still counts as present short day
        presentDays += 1;
      } else {
        presentDays += 1;
        if (record.isLate || record.status === "LATE") lateArrivals += 1;
        if (record.isEarlyDeparture) earlyDepartures += 1;
        if (record.totalHours) totalWorkingHours += Number(record.totalHours);
      }
      continue;
    }

    // Attendance-marked holiday / week-off (even if not in holiday master / schedule)
    if (record?.status === "HOLIDAY") {
      holidaysCount += 1;
      workingDays -= 1;
      continue;
    }
    if (record?.status === "WEEKLY_OFF") {
      weeklyOffs += 1;
      workingDays -= 1;
      continue;
    }

    // No row for anyone that day → company off (not individual LOP)
    if (!record && !companyAttendanceDates.has(key)) {
      holidaysCount += 1;
      workingDays -= 1;
      continue;
    }

    // Company public holiday day but this employee has no row yet → paid holiday, not LOP
    if (!record && holidayDates.has(key)) {
      holidaysCount += 1;
      workingDays -= 1;
      continue;
    }

    // Missing punch on a day where nobody worked (only holiday/off/leave marks) → not LOP
    if (!record && !companyWorkingDates.has(key)) {
      holidaysCount += 1;
      workingDays -= 1;
      continue;
    }

    // Explicit ABSENT (import/manual) or missing punch on a working day = unpaid LOP
    if (!record || record.status === "ABSENT") {
      absentDays += 1;
      continue;
    }

    if (record.status === "ON_LEAVE") {
      // Marked on leave (import/matrix/approval) → paid leave
      approvedLeaves += 1;
      paidLeaves += 1;
      continue;
    }

    if (record.status === "WORK_FROM_HOME") {
      wfhDays += 1;
      presentDays += 1;
      if (record.totalHours) totalWorkingHours += Number(record.totalHours);
      continue;
    }

    if (record.status === "HALF_DAY") {
      halfDays += 1;
    } else {
      presentDays += 1;
    }
    if (record.isLate || record.status === "LATE") lateArrivals += 1;
    if (record.isEarlyDeparture) earlyDepartures += 1;
    if (record.totalHours) totalWorkingHours += Number(record.totalHours);
  }

  const attendancePercentage =
    workingDays > 0
      ? Number((((presentDays + halfDays * 0.5 + paidLeaves) / workingDays) * 100).toFixed(2))
      : 0;

  return {
    totalCalendarDays: days.length,
    totalWorkingDays: workingDays,
    presentDays: Number(presentDays.toFixed(2)),
    absentDays: Number(absentDays.toFixed(2)),
    halfDays: Number(halfDays.toFixed(2)),
    approvedLeaves: Number(approvedLeaves.toFixed(2)),
    paidLeaves: Number(paidLeaves.toFixed(2)),
    unpaidLeaves: Number(unpaidLeaves.toFixed(2)),
    holidays: holidaysCount,
    weeklyOffs,
    lateArrivals,
    earlyDepartures,
    wfhDays,
    shortLeaveDays,
    totalWorkingHours: Number(totalWorkingHours.toFixed(2)),
    attendancePercentage,
  };
}

export function attendanceStatusBadge(status: AttendanceStatus) {
  const map: Record<AttendanceStatus, string> = {
    PRESENT: "bg-emerald-100 text-emerald-700",
    ABSENT: "bg-rose-100 text-rose-700",
    HALF_DAY: "bg-amber-100 text-amber-700",
    LATE: "bg-orange-100 text-orange-700",
    ON_LEAVE: "bg-sky-100 text-sky-700",
    HOLIDAY: "bg-violet-100 text-violet-700",
    WEEKLY_OFF: "bg-slate-100 text-slate-600",
    WORK_FROM_HOME: "bg-indigo-100 text-indigo-700",
    SHORT_LEAVE: "bg-amber-100 text-amber-800",
  };
  return map[status];
}

export type AttendanceCreateInput = Prisma.AttendanceUncheckedCreateInput;
