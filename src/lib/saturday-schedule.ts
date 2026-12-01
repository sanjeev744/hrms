import { getDay, addDays, startOfMonth, endOfMonth, eachDayOfInterval } from "date-fns";
import type { SaturdayWorkGroup } from "@prisma/client";
import { prisma } from "./prisma";
import { getCompanySettings, type CompanySettings } from "./settings";
import { isWeeklyOffDay } from "./working-days";
import { parseDateInput, toDateKey, toDateOnly } from "./utils";

/** Anchor Saturday: Group A works, Group B holiday. Cycle continues weekly forever. */
export const SATURDAY_ROTATION_ANCHOR = "2026-12-05";

export type SaturdayGroup = "GROUP_A" | "GROUP_B";

export type SaturdayDayStatus = {
  isWeeklyOff: boolean;
  isSaturday: boolean;
  isSunday: boolean;
  group: SaturdayGroup | null;
  /** true when a per-employee override decided the day */
  overridden: boolean;
  /** Expected working from rotation (before override), when grouped */
  rotationWorking: boolean | null;
  label: "WORKING" | "HOLIDAY" | "WEEKLY_OFF" | "SUNDAY" | "COMPANY_POLICY";
};

export type SaturdayScheduleContext = {
  settings: CompanySettings;
  anchor: Date;
  /** employeeId → group */
  groups: Map<number, SaturdayGroup>;
  /** `${employeeId}:${yyyy-MM-dd}` → isWorking */
  overrides: Map<string, boolean>;
};

function utcDayDiff(a: Date, b: Date) {
  const aUtc = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate());
  const bUtc = Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate());
  return Math.round((aUtc - bUtc) / (24 * 60 * 60 * 1000));
}

export function getRotationAnchorDate(anchorKey = SATURDAY_ROTATION_ANCHOR) {
  return parseDateInput(anchorKey);
}

/**
 * Continuous week index from the anchor Saturday (can be negative for dates before anchor).
 * Even index → Group A works; odd index → Group B works.
 */
export function getSaturdayRotationIndex(date: Date, anchor = getRotationAnchorDate()) {
  const dayKey = toDateKey(date);
  const d = parseDateInput(dayKey);
  if (d.getUTCDay() !== 6) {
    throw new Error(`getSaturdayRotationIndex requires a Saturday (got ${dayKey})`);
  }
  const days = utcDayDiff(d, anchor);
  return Math.round(days / 7);
}

export function isGroupWorkingOnSaturday(
  group: SaturdayGroup,
  date: Date,
  anchor = getRotationAnchorDate()
) {
  const idx = getSaturdayRotationIndex(date, anchor);
  // Positive modulo so negative weeks before the anchor stay correct
  const groupAWorks = ((idx % 2) + 2) % 2 === 0;
  return group === "GROUP_A" ? groupAWorks : !groupAWorks;
}

export function overrideKey(employeeId: number, dateKey: string) {
  return `${employeeId}:${dateKey}`;
}

export async function loadSaturdayScheduleContext(
  employeeIds: number[],
  rangeStart: Date,
  rangeEnd: Date
): Promise<SaturdayScheduleContext> {
  const settings = await getCompanySettings();
  const anchor = getRotationAnchorDate();
  const ids = [...new Set(employeeIds.filter(Boolean))];

  if (!ids.length) {
    return { settings, anchor, groups: new Map(), overrides: new Map() };
  }

  const [assignments, overrides] = await Promise.all([
    prisma.employeeSaturdayAssignment.findMany({
      where: { employeeId: { in: ids } },
    }),
    prisma.saturdayDayOverride.findMany({
      where: {
        employeeId: { in: ids },
        date: { gte: toDateOnly(rangeStart), lte: toDateOnly(rangeEnd) },
      },
    }),
  ]);

  const groups = new Map<number, SaturdayGroup>();
  for (const a of assignments) {
    groups.set(a.employeeId, a.group);
  }

  const overrideMap = new Map<string, boolean>();
  for (const o of overrides) {
    overrideMap.set(overrideKey(o.employeeId, toDateKey(o.date)), o.isWorking);
  }

  return { settings, anchor, groups, overrides: overrideMap };
}

/**
 * Resolve whether a calendar day is a weekly off for a specific employee.
 * Sunday always off. Saturday uses override → group rotation → company policy.
 */
export function resolveEmployeeWeeklyOff(
  date: Date,
  employeeId: number | null | undefined,
  ctx: Pick<SaturdayScheduleContext, "settings" | "anchor" | "groups" | "overrides">
): SaturdayDayStatus {
  const dayKey = toDateKey(date);
  const probe = parseDateInput(dayKey);
  const dow = probe.getUTCDay(); // 0 Sun … 6 Sat for UTC date-only values
  const isSunday = dow === 0;
  const isSaturday = dow === 6;

  if (isSunday) {
    return {
      isWeeklyOff: true,
      isSaturday: false,
      isSunday: true,
      group: null,
      overridden: false,
      rotationWorking: null,
      label: "SUNDAY",
    };
  }

  if (!isSaturday) {
    const off = isWeeklyOffDay(date, ctx.settings);
    return {
      isWeeklyOff: off,
      isSaturday: false,
      isSunday: false,
      group: null,
      overridden: false,
      rotationWorking: null,
      label: off ? "WEEKLY_OFF" : "WORKING",
    };
  }

  const group = employeeId ? ctx.groups.get(employeeId) || null : null;
  const rotationWorking =
    group != null ? isGroupWorkingOnSaturday(group, probe, ctx.anchor) : null;

  if (employeeId) {
    const ov = ctx.overrides.get(overrideKey(employeeId, dayKey));
    if (ov !== undefined) {
      return {
        isWeeklyOff: !ov,
        isSaturday: true,
        isSunday: false,
        group,
        overridden: true,
        rotationWorking,
        label: ov ? "WORKING" : "HOLIDAY",
      };
    }
  }

  if (group != null && rotationWorking != null) {
    return {
      isWeeklyOff: !rotationWorking,
      isSaturday: true,
      isSunday: false,
      group,
      overridden: false,
      rotationWorking,
      label: rotationWorking ? "WORKING" : "HOLIDAY",
    };
  }

  // Unassigned employees follow company Saturday policy
  const companyOff = isWeeklyOffDay(date, ctx.settings);
  return {
    isWeeklyOff: companyOff,
    isSaturday: true,
    isSunday: false,
    group: null,
    overridden: false,
    rotationWorking: null,
    label: "COMPANY_POLICY",
  };
}

export async function isEmployeeWeeklyOffDay(employeeId: number | null | undefined, date: Date) {
  const ctx = await loadSaturdayScheduleContext(
    employeeId ? [employeeId] : [],
    date,
    date
  );
  return resolveEmployeeWeeklyOff(date, employeeId, ctx).isWeeklyOff;
}

/** Month-wise schedule preview for Group A / Group B (no employee overrides). */
export function buildGroupSaturdayMonthPreview(year: number, month: number) {
  const start = startOfMonth(new Date(year, month - 1, 1));
  const end = endOfMonth(start);
  const anchor = getRotationAnchorDate();
  const saturdays = eachDayOfInterval({ start, end }).filter((d) => getDay(d) === 6);

  return saturdays.map((date) => {
    const aWorking = isGroupWorkingOnSaturday("GROUP_A", date, anchor);
    return {
      date: toDateKey(date),
      label: date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        weekday: "short",
      }),
      groupA: aWorking ? ("Working" as const) : ("Holiday" as const),
      groupB: aWorking ? ("Holiday" as const) : ("Working" as const),
      rotationIndex: getSaturdayRotationIndex(date, anchor),
    };
  });
}

/** List upcoming Saturdays from a start date (inclusive if Saturday). */
export function listSaturdays(from: Date, count: number) {
  const startKey = toDateKey(from);
  let d = parseDateInput(startKey);
  // convert to local calendar for getDay walking
  let cursor = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  while (getDay(cursor) !== 6) cursor = addDays(cursor, 1);
  const out: Date[] = [];
  for (let i = 0; i < count; i++) {
    out.push(new Date(cursor));
    cursor = addDays(cursor, 7);
  }
  return out;
}

export function groupLabel(group: SaturdayWorkGroup | SaturdayGroup | null | undefined) {
  if (group === "GROUP_A") return "Group A";
  if (group === "GROUP_B") return "Group B";
  return "Unassigned";
}
