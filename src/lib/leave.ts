import { prisma } from "./prisma";
import { parseDateInput, toDateOnly } from "./utils";
import { getCompanySettings } from "./settings";
import { eachDayOfInterval } from "date-fns";
import { isWeeklyOffDay } from "./working-days";
import { getPolicyRules, type LeavePolicyRules } from "./leave-policy";

export type CountLeaveDaysOptions = {
  sandwichMode?: boolean;
  includeWeeklyOffs?: boolean;
  includeHolidays?: boolean;
  rules?: LeavePolicyRules;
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

  const settings = await getCompanySettings();
  const holidays = await prisma.holiday.findMany({
    where: {
      date: { gte: toDateOnly(startDate), lte: toDateOnly(endDate) },
    },
  });
  const holidaySet = new Set(holidays.map((h) => h.date.toISOString().slice(0, 10)));

  const days = eachDayOfInterval({ start: startDate, end: endDate });
  let count = 0;
  for (const day of days) {
    const key = day.toISOString().slice(0, 10);
    const weeklyOff = isWeeklyOffDay(day, settings);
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
  dayType: "FULL_DAY" | "HALF_DAY" | "SHORT_LEAVE"
) {
  return countLeaveDays(startDate, endDate, dayType, {
    sandwichMode: false,
    includeWeeklyOffs: false,
    includeHolidays: false,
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
