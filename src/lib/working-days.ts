import { getDay } from "date-fns";
import type { CompanySettings } from "./settings";

/** Which Saturday of the month (1–5). */
export function getSaturdayOrdinalInMonth(date: Date): number {
  let count = 0;
  const year = date.getFullYear();
  const month = date.getMonth();
  const dayOfMonth = date.getDate();
  for (let d = 1; d <= dayOfMonth; d++) {
    if (getDay(new Date(year, month, d)) === 6) count += 1;
  }
  return count;
}

/**
 * Weekly off rules:
 * - Sunday (0): permanently off
 * - Saturday (6): per saturday_off_policy
 *   - ALTERNATE_2_4 (default): 2nd & 4th Saturday off
 *   - ALTERNATE_1_3: 1st & 3rd Saturday off
 *   - ALL: every Saturday off
 *   - NONE: every Saturday working
 * - Other days: based on weekly_working_days
 */
export function isWeeklyOffDay(
  date: Date,
  settings: Pick<CompanySettings, "weekly_working_days" | "saturday_off_policy">
): boolean {
  const dow = getDay(date); // 0 Sun … 6 Sat

  if (dow === 0) return true; // Sunday permanently off

  if (dow === 6) {
    const policy = settings.saturday_off_policy || "ALTERNATE_2_4";
    if (policy === "ALL") return true;
    if (policy === "NONE") return false;
    const nth = getSaturdayOrdinalInMonth(date);
    if (policy === "ALTERNATE_1_3") return nth === 1 || nth === 3;
    // ALTERNATE_2_4 — common "alternate Saturday off"
    return nth === 2 || nth === 4;
  }

  return !settings.weekly_working_days.includes(dow);
}
