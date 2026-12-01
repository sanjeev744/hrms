import { differenceInMinutes, eachDayOfInterval, format, startOfMonth, endOfMonth } from "date-fns";
import { prisma } from "./prisma";
import { getCompanySettings } from "./settings";
import { parseTimeOnDate } from "./attendance";
import { isWeeklyOffDay } from "./working-days";
import { toDateOnly } from "./utils";

export type LeavePolicyRules = {
  leaveYearStartMonth: number;
  leaveYearStartDay: number;
  quarterlyAllocation: { CL: number; ML: number; SWL: number };
  annualAllocation: { CL: number; ML: number; SWL: number };
  shortLeave: {
    maxHours: number;
    overHoursEqualsHalfDay: boolean;
    monthlyShortLeaves: number;
    monthlyHalfDays: number;
    allowanceMode: "2_SHORT_OR_1_HALF" | "CUSTOM";
  };
  lateArrival: {
    thresholdMinutes: number;
    monthlyRelaxation: number;
    convertToShortLeave: boolean;
  };
  casualLeaveNotice: {
    minWorkingDaysAdvance: number;
    overDaysThreshold: number;
    minWorkingDaysAdvanceIfOver: number;
    mode: "WARN" | "BLOCK";
  };
  sandwich: {
    enabled: boolean;
    countWeeklyOffs: boolean;
    countHolidays: boolean;
    flagForHrReview: boolean;
    consumeSandwichBalance: boolean;
  };
  wfh: {
    salaryPercent: number;
  };
};

export const defaultLeavePolicyRules: LeavePolicyRules = {
  leaveYearStartMonth: 4,
  leaveYearStartDay: 1,
  quarterlyAllocation: { CL: 3, ML: 1, SWL: 1 },
  annualAllocation: { CL: 12, ML: 4, SWL: 4 },
  shortLeave: {
    maxHours: 2,
    overHoursEqualsHalfDay: true,
    monthlyShortLeaves: 2,
    monthlyHalfDays: 1,
    allowanceMode: "2_SHORT_OR_1_HALF",
  },
  lateArrival: {
    thresholdMinutes: 15,
    monthlyRelaxation: 1,
    convertToShortLeave: true,
  },
  casualLeaveNotice: {
    minWorkingDaysAdvance: 5,
    overDaysThreshold: 2,
    minWorkingDaysAdvanceIfOver: 14,
    mode: "WARN",
  },
  sandwich: {
    enabled: true,
    countWeeklyOffs: true,
    countHolidays: false,
    flagForHrReview: true,
    consumeSandwichBalance: true,
  },
  wfh: {
    salaryPercent: 50,
  },
};

export function getLeaveYearKey(date: Date = new Date()): string {
  const month = date.getUTCMonth() + 1;
  const year = date.getUTCFullYear();
  if (month >= 4) return `${year}-${year + 1}`;
  return `${year - 1}-${year}`;
}

export function getLeaveYearStartYear(leaveYearKey: string): number {
  const start = parseInt(leaveYearKey.split("-")[0], 10);
  return Number.isNaN(start) ? new Date().getUTCFullYear() : start;
}

export function getLeaveYearBounds(leaveYearKey: string): { start: Date; end: Date } {
  const startYear = getLeaveYearStartYear(leaveYearKey);
  return {
    start: new Date(Date.UTC(startYear, 3, 1)),
    end: new Date(Date.UTC(startYear + 1, 2, 31)),
  };
}

export function getQuarter(date: Date): 1 | 2 | 3 | 4 {
  const month = date.getUTCMonth() + 1;
  if (month >= 4 && month <= 6) return 1;
  if (month >= 7 && month <= 9) return 2;
  if (month >= 10 && month <= 12) return 3;
  return 4;
}

export function mergePolicyRules(raw?: unknown): LeavePolicyRules {
  if (!raw || typeof raw !== "object") return { ...defaultLeavePolicyRules };
  return {
    ...defaultLeavePolicyRules,
    ...(raw as Partial<LeavePolicyRules>),
    quarterlyAllocation: {
      ...defaultLeavePolicyRules.quarterlyAllocation,
      ...((raw as Partial<LeavePolicyRules>).quarterlyAllocation || {}),
    },
    annualAllocation: {
      ...defaultLeavePolicyRules.annualAllocation,
      ...((raw as Partial<LeavePolicyRules>).annualAllocation || {}),
    },
    shortLeave: {
      ...defaultLeavePolicyRules.shortLeave,
      ...((raw as Partial<LeavePolicyRules>).shortLeave || {}),
    },
    lateArrival: {
      ...defaultLeavePolicyRules.lateArrival,
      ...((raw as Partial<LeavePolicyRules>).lateArrival || {}),
    },
    casualLeaveNotice: {
      ...defaultLeavePolicyRules.casualLeaveNotice,
      ...((raw as Partial<LeavePolicyRules>).casualLeaveNotice || {}),
    },
    sandwich: {
      ...defaultLeavePolicyRules.sandwich,
      ...((raw as Partial<LeavePolicyRules>).sandwich || {}),
    },
    wfh: {
      ...defaultLeavePolicyRules.wfh,
      ...((raw as Partial<LeavePolicyRules>).wfh || {}),
    },
  };
}

export async function getActivePolicy() {
  return prisma.companyLeavePolicy.findFirst({
    where: { status: "ACTIVE" },
    include: { rules: true },
    orderBy: { effectiveFrom: "desc" },
  });
}

export async function getPolicyRules(
  policyOrId?: number | { id: number; rules?: { rules: unknown } | null } | null
): Promise<LeavePolicyRules> {
  if (!policyOrId) {
    const active = await getActivePolicy();
    return mergePolicyRules(active?.rules?.rules);
  }
  if (typeof policyOrId === "number") {
    const rule = await prisma.leavePolicyRule.findUnique({ where: { policyId: policyOrId } });
    return mergePolicyRules(rule?.rules);
  }
  if (policyOrId.rules?.rules) return mergePolicyRules(policyOrId.rules.rules);
  const rule = await prisma.leavePolicyRule.findUnique({ where: { policyId: policyOrId.id } });
  return mergePolicyRules(rule?.rules);
}

export async function countWorkingDaysBetween(
  fromExclusive: Date,
  toInclusive: Date
): Promise<number> {
  const settings = await getCompanySettings();
  const start = new Date(fromExclusive);
  start.setUTCDate(start.getUTCDate() + 1);
  if (start > toInclusive) return 0;

  const holidays = await prisma.holiday.findMany({
    where: {
      date: { gte: toDateOnly(start), lte: toDateOnly(toInclusive) },
    },
  });
  const holidaySet = new Set(holidays.map((h) => h.date.toISOString().slice(0, 10)));

  let count = 0;
  for (const day of eachDayOfInterval({ start, end: toInclusive })) {
    if (isWeeklyOffDay(day, settings)) continue;
    if (holidaySet.has(day.toISOString().slice(0, 10))) continue;
    count += 1;
  }
  return count;
}

export async function validateCasualLeaveNotice(startDate: Date, totalDays: number) {
  const rules = await getPolicyRules();
  const requiredWorkingDays =
    totalDays > rules.casualLeaveNotice.overDaysThreshold
      ? rules.casualLeaveNotice.minWorkingDaysAdvanceIfOver
      : rules.casualLeaveNotice.minWorkingDaysAdvance;

  const today = toDateOnly(new Date());
  const actualWorkingDays = await countWorkingDaysBetween(today, toDateOnly(startDate));
  const compliant = actualWorkingDays >= requiredWorkingDays;

  return {
    compliant,
    requiredWorkingDays,
    actualWorkingDays,
    mode: rules.casualLeaveNotice.mode,
  };
}

export type SandwichEvaluation = {
  flagged: boolean;
  appliedLeaveDays: number;
  includedWeeklyOffDays: number;
  includedHolidayDays: number;
  totalCalculatedDays: number;
  usesBalance: boolean;
};

export async function evaluateSandwichLeave(
  startDate: Date,
  endDate: Date,
  dayType: "FULL_DAY" | "HALF_DAY" | "SHORT_LEAVE",
  rules?: LeavePolicyRules,
  employeeId?: number | null
): Promise<SandwichEvaluation> {
  const policyRules = rules || (await getPolicyRules());
  if (!policyRules.sandwich.enabled || dayType !== "FULL_DAY") {
    return {
      flagged: false,
      appliedLeaveDays: dayType === "HALF_DAY" ? 0.5 : dayType === "SHORT_LEAVE" ? 0 : 0,
      includedWeeklyOffDays: 0,
      includedHolidayDays: 0,
      totalCalculatedDays: dayType === "HALF_DAY" ? 0.5 : 0,
      usesBalance: false,
    };
  }

  const { loadSaturdayScheduleContext, resolveEmployeeWeeklyOff } = await import(
    "./saturday-schedule"
  );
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
  const holidaySet = new Set(holidays.map((h) => h.date.toISOString().slice(0, 10)));

  const days = eachDayOfInterval({ start: startDate, end: endDate });
  let appliedLeaveDays = 0;
  let includedWeeklyOffDays = 0;
  let includedHolidayDays = 0;
  let hasWorkingDay = false;
  let hasWeeklyOffAdjacent = false;

  for (const day of days) {
    const key = day.toISOString().slice(0, 10);
    const weeklyOff = resolveEmployeeWeeklyOff(day, employeeId, scheduleCtx).isWeeklyOff;
    const holiday = holidaySet.has(key);

    if (weeklyOff) {
      includedWeeklyOffDays += 1;
      hasWeeklyOffAdjacent = true;
      continue;
    }
    if (holiday) {
      includedHolidayDays += 1;
      continue;
    }
    appliedLeaveDays += 1;
    hasWorkingDay = true;
  }

  const countWeekly = policyRules.sandwich.countWeeklyOffs;
  const countHolidays = policyRules.sandwich.countHolidays;
  const sandwichDays =
    (countWeekly ? includedWeeklyOffDays : 0) + (countHolidays ? includedHolidayDays : 0);
  const flagged =
    policyRules.sandwich.flagForHrReview &&
    hasWorkingDay &&
    hasWeeklyOffAdjacent &&
    sandwichDays > 0;

  const totalCalculatedDays =
    appliedLeaveDays +
    (countWeekly ? includedWeeklyOffDays : 0) +
    (countHolidays ? includedHolidayDays : 0);

  return {
    flagged,
    appliedLeaveDays,
    includedWeeklyOffDays,
    includedHolidayDays,
    totalCalculatedDays: Math.max(appliedLeaveDays, totalCalculatedDays),
    usesBalance: flagged && policyRules.sandwich.consumeSandwichBalance,
  };
}

const POLICY_TYPE_CODES = ["CL", "ML", "SWL"] as const;

export async function ensureEmployeeLeaveAllocations(
  employeeId: number,
  leaveYearKey?: string
) {
  const key = leaveYearKey || getLeaveYearKey();
  const year = getLeaveYearStartYear(key);
  const rules = await getPolicyRules();
  const active = await getActivePolicy();

  const types = await prisma.leaveType.findMany({
    where: { code: { in: [...POLICY_TYPE_CODES] }, isActive: true },
  });

  const results = [];
  for (const lt of types) {
    const code = lt.code as keyof typeof rules.quarterlyAllocation;
    const q = rules.quarterlyAllocation[code] ?? 0;
    const annual = rules.annualAllocation[code] ?? lt.annualAllocation;

    const allocation = await prisma.leaveAllocation.upsert({
      where: {
        employeeId_leaveTypeId_leaveYearKey: {
          employeeId,
          leaveTypeId: lt.id,
          leaveYearKey: key,
        },
      },
      update: {
        q1: q,
        q2: q,
        q3: q,
        q4: q,
        annualTotal: annual,
        year,
      },
      create: {
        employeeId,
        leaveTypeId: lt.id,
        leaveYearKey: key,
        year,
        q1: q,
        q2: q,
        q3: q,
        q4: q,
        annualTotal: annual,
      },
    });

    await prisma.leaveBalance.upsert({
      where: {
        employeeId_leaveTypeId_year: {
          employeeId,
          leaveTypeId: lt.id,
          year,
        },
      },
      update: {
        leaveYearKey: key,
        allocated: annual,
        q1Allocated: q,
        q2Allocated: q,
        q3Allocated: q,
        q4Allocated: q,
      },
      create: {
        employeeId,
        leaveTypeId: lt.id,
        year,
        leaveYearKey: key,
        allocated: annual,
        used: 0,
        pending: 0,
        carriedForward: 0,
        q1Allocated: q,
        q2Allocated: q,
        q3Allocated: q,
        q4Allocated: q,
      },
    });

    results.push(allocation);
  }

  return { leaveYearKey: key, year, policyId: active?.id ?? null, allocations: results };
}

export async function getEmployeeLeaveDashboard(employeeId: number, leaveYearKey?: string) {
  const key = leaveYearKey || getLeaveYearKey();
  const year = getLeaveYearStartYear(key);
  const bounds = getLeaveYearBounds(key);
  const quarter = getQuarter(new Date());
  const policy = await getActivePolicy();
  const rules = await getPolicyRules(policy);

  await ensureEmployeeLeaveAllocations(employeeId, key);

  const [balances, allocations, shortLeaves, lateArrivals, wfh, sandwichPending] =
    await Promise.all([
      prisma.leaveBalance.findMany({
        where: { employeeId, year },
        include: { leaveType: true },
      }),
      prisma.leaveAllocation.findMany({
        where: { employeeId, leaveYearKey: key },
        include: { leaveType: true },
      }),
      prisma.shortLeaveRecord.findMany({
        where: {
          employeeId,
          date: { gte: startOfMonth(new Date()), lte: endOfMonth(new Date()) },
          status: { in: ["APPROVED", "AUTO", "PENDING"] },
        },
      }),
      prisma.lateArrivalRecord.findMany({
        where: {
          employeeId,
          date: { gte: startOfMonth(new Date()), lte: endOfMonth(new Date()) },
        },
      }),
      prisma.workFromHomeRecord.findMany({
        where: {
          employeeId,
          date: { gte: bounds.start, lte: bounds.end },
        },
        orderBy: { date: "desc" },
        take: 20,
      }),
      prisma.sandwichLeaveRecord.findMany({
        where: { employeeId, hrConfirmed: false },
        include: { leaveRequest: { include: { leaveType: true } } },
      }),
    ]);

  const shortLeaveUsed = shortLeaves.filter((s) =>
    ["APPROVED", "AUTO"].includes(s.status)
  ).length;
  const relaxationsUsed = lateArrivals.filter((l) => l.usedRelaxation).length;

  return {
    leaveYearKey: key,
    year,
    quarter,
    bounds,
    policy: policy
      ? {
          id: policy.id,
          name: policy.name,
          version: policy.version,
          leaveYearKey: policy.leaveYearKey,
          status: policy.status,
          pdfPath: policy.pdfPath,
        }
      : null,
    rules,
    balances: balances.map((b) => ({
      ...b,
      available:
        Number(b.allocated) + Number(b.carriedForward) - Number(b.used) - Number(b.pending),
    })),
    allocations,
    monthly: {
      shortLeavesUsed: shortLeaveUsed,
      shortLeavesAllowance: rules.shortLeave.monthlyShortLeaves,
      halfDayAllowance: rules.shortLeave.monthlyHalfDays,
      lateRelaxationsUsed: relaxationsUsed,
      lateRelaxationAllowance: rules.lateArrival.monthlyRelaxation,
      lateArrivals: lateArrivals.length,
    },
    wfhRecent: wfh,
    sandwichPendingReview: sandwichPending,
  };
}

export async function getShortLeaveMonthlyUsage(employeeId: number, date: Date = new Date()) {
  const start = toDateOnly(startOfMonth(date));
  const end = toDateOnly(endOfMonth(date));
  const records = await prisma.shortLeaveRecord.findMany({
    where: {
      employeeId,
      date: { gte: start, lte: end },
      status: { in: ["APPROVED", "AUTO", "PENDING"] },
    },
  });
  return {
    count: records.length,
    records,
  };
}

export async function ensureShortLeaveMonthlyAllowance(
  employeeId: number,
  date: Date = new Date()
): Promise<{ allowed: boolean; used: number; limit: number; message?: string }> {
  const rules = await getPolicyRules();
  const usage = await getShortLeaveMonthlyUsage(employeeId, date);
  const limit = rules.shortLeave.monthlyShortLeaves;
  if (usage.count >= limit) {
    return {
      allowed: false,
      used: usage.count,
      limit,
      message: `Monthly short leave allowance of ${limit} already used (or 1 half-day equivalent).`,
    };
  }
  return { allowed: true, used: usage.count, limit };
}

export async function recordLateArrivalOnCheckIn(
  employeeId: number,
  checkIn: Date,
  attendanceId: number
) {
  const settings = await getCompanySettings();
  const rules = await getPolicyRules();
  const threshold = rules.lateArrival.thresholdMinutes || settings.late_after_minutes || 15;
  const officeStart = parseTimeOnDate(checkIn, settings.office_start_time);
  const lateMinutes = Math.max(0, differenceInMinutes(checkIn, officeStart));

  if (lateMinutes <= threshold) {
    return null;
  }

  const date = toDateOnly(checkIn);
  const monthStart = toDateOnly(startOfMonth(checkIn));
  const monthEnd = toDateOnly(endOfMonth(checkIn));

  const existing = await prisma.lateArrivalRecord.findUnique({
    where: { employeeId_date: { employeeId, date } },
  });
  if (existing) return existing;

  const relaxationsUsed = await prisma.lateArrivalRecord.count({
    where: {
      employeeId,
      date: { gte: monthStart, lte: monthEnd },
      usedRelaxation: true,
    },
  });

  const useRelaxation = relaxationsUsed < rules.lateArrival.monthlyRelaxation;
  const convert = !useRelaxation && rules.lateArrival.convertToShortLeave;

  const late = await prisma.lateArrivalRecord.create({
    data: {
      employeeId,
      date,
      checkInAt: checkIn,
      officeStartTime: settings.office_start_time,
      lateMinutes,
      thresholdMinutes: threshold,
      usedRelaxation: useRelaxation,
      convertedToShortLeave: false,
      attendanceId,
    },
  });

  if (!convert) {
    return late;
  }

  const allowance = await ensureShortLeaveMonthlyAllowance(employeeId, checkIn);
  const durationMinutes = Math.min(lateMinutes, rules.shortLeave.maxHours * 60);

  const shortLeave = await prisma.shortLeaveRecord.create({
    data: {
      employeeId,
      date,
      startTime: officeStart,
      endTime: checkIn,
      durationMinutes,
      reason: `Auto short leave from late arrival (${lateMinutes} min)`,
      status: "AUTO",
      source: "LATE_ARRIVAL",
      lateArrivalId: late.id,
      attendanceId,
    },
  });

  await prisma.lateArrivalRecord.update({
    where: { id: late.id },
    data: {
      convertedToShortLeave: true,
      shortLeaveId: shortLeave.id,
    },
  });

  await prisma.attendance.update({
    where: { id: attendanceId },
    data: {
      status: allowance.allowed ? "SHORT_LEAVE" : "HALF_DAY",
      isLate: true,
      notes: allowance.allowed
        ? "Late arrival converted to short leave"
        : "Late arrival exceeded short-leave allowance; marked half day",
    },
  });

  return prisma.lateArrivalRecord.findUnique({
    where: { id: late.id },
    include: { shortLeave: true },
  });
}

export async function writeLeavePolicyAudit(input: {
  policyId?: number | null;
  actorUserId: number;
  action: string;
  entityType: string;
  entityId?: number | null;
  before?: unknown;
  after?: unknown;
  remarks?: string | null;
}) {
  return prisma.leavePolicyAuditLog.create({
    data: {
      policyId: input.policyId ?? null,
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      before: input.before as object | undefined,
      after: input.after as object | undefined,
      remarks: input.remarks ?? null,
    },
  });
}
