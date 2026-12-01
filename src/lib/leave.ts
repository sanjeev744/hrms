import { prisma } from "./prisma";
import { parseDateInput, toDateOnly, toDateKey } from "./utils";
import { eachDayOfInterval } from "date-fns";
import { getPolicyRules, type LeavePolicyRules } from "./leave-policy";
import {
  loadSaturdayScheduleContext,
  resolveEmployeeWeeklyOff,
} from "./saturday-schedule";

export type CountLeaveDaysOptions = {
  sandwichMode?: boolean;
  includeWeeklyOffs?: boolean;
  includeHolidays?: boolean;
  rules?: LeavePolicyRules;
  employeeId?: number | null;
};

export async function countLeaveDays(
  startDate: Date,
  endDate: Date,
  dayType: "FULL_DAY" | "HALF_DAY" | "SHORT_LEAVE",
  options?: CountLeaveDaysOptions
) {
  if (dayType === "HALF_DAY") return 0.5;
  if (dayType === "SHORT_LEAVE") return 0;

  const rules = options?.rules || (await getPolicyRules());
  // Default remains exclude offs/holidays; enable sandwich counting only when explicitly requested
  // or when sandwichMode option is true (policy-aware callers).
  const sandwichMode = options?.sandwichMode === true;
  const includeWeeklyOffs =
    options?.includeWeeklyOffs ??
    (sandwichMode && rules.sandwich.enabled && rules.sandwich.countWeeklyOffs);
  const includeHolidays =
    options?.includeHolidays ?? (sandwichMode && rules.sandwich.countHolidays);

  const employeeId = options?.employeeId ?? null;
  const scheduleCtx = await loadSaturdayScheduleContext(
    employeeId ? [employeeId] : [],
    startDate,
    endDate
  );
  const holidays = await prisma.holiday.findMany({
    where: {
      date: { gte: toDateOnly(startDate), lte: toDateOnly(endDate) },
    },
  });
  const holidaySet = new Set(holidays.map((h) => toDateKey(h.date)));

  const days = eachDayOfInterval({ start: startDate, end: endDate });
  let count = 0;
  for (const day of days) {
    const key = toDateKey(day);
    const weeklyOff = resolveEmployeeWeeklyOff(day, employeeId, scheduleCtx).isWeeklyOff;
    const holiday = holidaySet.has(key);

    if (weeklyOff) {
      if (includeWeeklyOffs) count += 1;
      continue;
    }
    if (holiday) {
      if (includeHolidays) count += 1;
      continue;
    }
    count += 1;
  }
  return count;
}

/** Standard leave day count excluding weekly offs and holidays (non-sandwich). */
export async function countWorkingLeaveDays(
  startDate: Date,
  endDate: Date,
  dayType: "FULL_DAY" | "HALF_DAY" | "SHORT_LEAVE",
  employeeId?: number | null
) {
  return countLeaveDays(startDate, endDate, dayType, {
    sandwichMode: false,
    includeWeeklyOffs: false,
    includeHolidays: false,
    employeeId,
  });
}

export async function hasOverlappingLeave(
  employeeId: number,
  startDate: Date,
  endDate: Date,
  excludeId?: number
) {
  const overlap = await prisma.leaveRequest.findFirst({
    where: {
      employeeId,
      id: excludeId ? { not: excludeId } : undefined,
      status: { in: ["PENDING", "APPROVED"] },
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
  });
  return !!overlap;
}

export function parseLeaveDates(start: string, end: string) {
  return {
    startDate: parseDateInput(start),
    endDate: parseDateInput(end),
  };
}
