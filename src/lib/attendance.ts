import { AttendanceStatus, Prisma } from "@prisma/client";
import { differenceInMinutes, format, startOfMonth, endOfMonth, eachDayOfInterval } from "date-fns";
import { prisma } from "./prisma";
import { getCompanySettings } from "./settings";
import { toDateOnly } from "./utils";
import { isWeeklyOffDay } from "./working-days";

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

export async function isHolidayOrWeeklyOff(date: Date) {
  const settings = await getCompanySettings();
  const weeklyOff = isWeeklyOffDay(date, settings);

  const holiday = await prisma.holiday.findFirst({
    where: { date: toDateOnly(date) },
  });

  return {
    weeklyOff,
    holiday: !!holiday,
    holidayName: holiday?.name,
  };
}

export async function getMonthlyAttendanceSummary(employeeId: number, year: number, month: number) {
  const start = startOfMonth(new Date(year, month - 1, 1));
  const end = endOfMonth(start);
  const settings = await getCompanySettings();
  const days = eachDayOfInterval({ start, end });

  const [records, leaves, holidays] = await Promise.all([
    prisma.attendance.findMany({
      where: {
        employeeId,
        date: { gte: toDateOnly(start), lte: toDateOnly(end) },
      },
    }),
    prisma.leaveRequest.findMany({
      where: {
        employeeId,
        status: "APPROVED",
        startDate: { lte: toDateOnly(end) },
        endDate: { gte: toDateOnly(start) },
      },
      include: { leaveType: true },
    }),
    prisma.holiday.findMany({
      where: { date: { gte: toDateOnly(start), lte: toDateOnly(end) } },
    }),
  ]);

  const holidayDates = new Set(holidays.map((h) => format(h.date, "yyyy-MM-dd")));
  const attendanceMap = new Map(records.map((r) => [format(r.date, "yyyy-MM-dd"), r]));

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
    const key = format(day, "yyyy-MM-dd");
    const isWeeklyOff = isWeeklyOffDay(day, settings);
    const isHoliday = holidayDates.has(key);

    if (isWeeklyOff) {
      weeklyOffs += 1;
      continue;
    }
    if (isHoliday) {
      holidaysCount += 1;
      continue;
    }

    workingDays += 1;
    const leave = leaves.find((l) => day >= l.startDate && day <= l.endDate);
    if (leave) {
      approvedLeaves += 1;
      if (leave.leaveType.isPaid) paidLeaves += 1;
      else unpaidLeaves += 1;
      continue;
    }

    const record = attendanceMap.get(key);
    if (!record || record.status === "ABSENT") {
      absentDays += 1;
      continue;
    }
    if (record.status === "WORK_FROM_HOME") {
      wfhDays += 1;
      presentDays += 1;
      if (record.totalHours) totalWorkingHours += Number(record.totalHours);
      continue;
    }
    if (record.status === "SHORT_LEAVE") {
      shortLeaveDays += 1;
      presentDays += 1;
      if (record.isLate) lateArrivals += 1;
      if (record.totalHours) totalWorkingHours += Number(record.totalHours);
      continue;
    }
    if (record.status === "HALF_DAY") halfDays += 1;
    else presentDays += 1;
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
    presentDays,
    absentDays,
    halfDays,
    approvedLeaves,
    paidLeaves,
    unpaidLeaves,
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
