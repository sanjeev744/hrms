import { Decimal } from "@prisma/client/runtime/library";
import { startOfMonth, endOfMonth } from "date-fns";
import { prisma } from "./prisma";
import { getMonthlyAttendanceSummary } from "./attendance";
import { toDateOnly } from "./utils";

export type SalaryDivisorMode = "CALENDAR_DAYS" | "WORKING_DAYS" | "FIXED_30";

export type PayrollSettings = {
  salary_divisor_type: SalaryDivisorMode;
  late_penalty_amount: number;
  late_penalty_after_count: number;
  early_departure_penalty_amount: number;
  half_day_deduction_factor: number;
  holidays_are_paid: boolean;
  weekly_offs_are_paid: boolean;
  pf_enabled: boolean;
  pf_employee_percent: number;
  esi_enabled: boolean;
  esi_employee_percent: number;
  esi_wage_ceiling: number;
  professional_tax_amount: number;
  professional_tax_threshold: number;
  /** Percent of per-day salary paid for approved WFH days (default 50 → 50% deduction). */
  wfh_salary_percent: number;
};

const defaultPayrollSettings: PayrollSettings = {
  salary_divisor_type: "FIXED_30",
  late_penalty_amount: 200,
  late_penalty_after_count: 3,
  early_departure_penalty_amount: 0,
  half_day_deduction_factor: 0.5,
  holidays_are_paid: true,
  weekly_offs_are_paid: true,
  pf_enabled: false,
  pf_employee_percent: 12,
  esi_enabled: false,
  esi_employee_percent: 0.75,
  esi_wage_ceiling: 21000,
  professional_tax_amount: 0,
  professional_tax_threshold: 0,
  wfh_salary_percent: 50,
};

export function money(n: number | string | Decimal) {
  return Number(Number(n).toFixed(2));
}

export async function getPayrollSettings(): Promise<PayrollSettings> {
  const rows = await prisma.payrollSetting.findMany();
  const result = { ...defaultPayrollSettings };
  for (const row of rows) {
    const key = row.key as keyof PayrollSettings;
    if (!(key in result)) continue;
    const value = row.value as unknown;
    if (value && typeof value === "object" && "value" in (value as object)) {
      (result as Record<string, unknown>)[key] = (value as { value: unknown }).value;
    } else {
      (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
}

export async function setPayrollSetting(key: string, value: unknown) {
  return prisma.payrollSetting.upsert({
    where: { key },
    create: { key, value: value as object },
    update: { value: value as object },
  });
}

export async function getActiveSalaryForPeriod(employeeId: number, year: number, month: number) {
  const periodEnd = new Date(Date.UTC(year, month, 0)); // last day of month
  return prisma.employeeSalary.findFirst({
    where: {
      employeeId,
      status: "ACTIVE",
      effectiveFrom: { lte: periodEnd },
    },
    // Prefer latest effective date; break ties with newest row id
    orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }],
  });
}

export function resolveSalaryDivisor(
  settings: PayrollSettings,
  summary: Awaited<ReturnType<typeof getMonthlyAttendanceSummary>>
) {
  switch (settings.salary_divisor_type) {
    case "CALENDAR_DAYS":
      return summary.totalCalendarDays;
    case "WORKING_DAYS":
      return Math.max(1, summary.totalWorkingDays);
    case "FIXED_30":
    default:
      return 30;
  }
}

export type CalculatedPayroll = {
  employeeId: number;
  year: number;
  month: number;
  salaryId: number;
  totalCalendarDays: number;
  totalWorkingDays: number;
  payableDays: number;
  presentDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  halfDays: number;
  absentDays: number;
  holidays: number;
  weeklyOffs: number;
  lateArrivals: number;
  salaryDivisor: number;
  perDaySalary: number;
  basicSalary: number;
  hra: number;
  otherAllowances: number;
  grossSalary: number;
  attendanceDeductions: number;
  otherDeductions: number;
  totalEarnings: number;
  totalDeductions: number;
  netSalary: number;
  earnings: Array<{
    category: string;
    label: string;
    amount: number;
    reason?: string;
    isManual?: boolean;
  }>;
  deductions: Array<{
    category: string;
    label: string;
    amount: number;
    reason?: string;
    isManual?: boolean;
  }>;
  snapshot: Record<string, unknown>;
};

export async function calculateEmployeePayroll(
  employeeId: number,
  year: number,
  month: number,
  extras?: {
    manualEarnings?: CalculatedPayroll["earnings"];
    manualDeductions?: CalculatedPayroll["deductions"];
  }
): Promise<CalculatedPayroll> {
  const monthStart = toDateOnly(startOfMonth(new Date(year, month - 1, 1)));
  const monthEnd = toDateOnly(endOfMonth(new Date(year, month - 1, 1)));

  const [settings, salary, summary, advances, loans, wfhRecords] = await Promise.all([
    getPayrollSettings(),
    getActiveSalaryForPeriod(employeeId, year, month),
    getMonthlyAttendanceSummary(employeeId, year, month),
    prisma.salaryAdvance.findMany({
      where: { employeeId, status: "ACTIVE", remainingAmount: { gt: 0 } },
    }),
    prisma.employeeLoan.findMany({
      where: { employeeId, status: "ACTIVE", remainingAmount: { gt: 0 } },
    }),
    prisma.workFromHomeRecord.findMany({
      where: {
        employeeId,
        status: "APPROVED",
        date: { gte: monthStart, lte: monthEnd },
      },
    }),
  ]);

  if (!salary) {
    throw new Error("No active salary configuration found for this employee.");
  }

  const gross = money(salary.grossSalary);
  const basic = money(salary.basicSalary);
  const hra = money(salary.hra);
  const otherAllowances = money(salary.otherAllowances);
  const divisor = Math.max(1, resolveSalaryDivisor(settings, summary));
  // Keep more precision for day-rate math; round only on displayed money lines
  const perDayExact = gross / divisor;
  const perDay = money(perDayExact);

  const unpaidLeaveDays = summary.unpaidLeaves;
  const absentDays = summary.absentDays;
  const halfDays = summary.halfDays;
  const paidLeaveDays = summary.paidLeaves;
  const presentDays = summary.presentDays;

  // Unique WFH days (approved records ∪ attendance WFH status)
  const wfhDateSet = new Set(wfhRecords.map((r) => r.date.toISOString().slice(0, 10)));
  const wfhDays = Math.max(wfhDateSet.size, summary.wfhDays || 0);
  const wfhPayPercent = Math.min(100, Math.max(0, settings.wfh_salary_percent ?? 50));
  const wfhPayFactor = wfhPayPercent / 100;
  const wfhDeductionFactor = 1 - wfhPayFactor;

  // presentDays includes WFH as full present — pay only configured WFH %
  const presentExcludingWfh = Math.max(0, presentDays - wfhDays);

  let payableDays = money(
    presentExcludingWfh +
      wfhDays * wfhPayFactor +
      paidLeaveDays +
      halfDays * (1 - settings.half_day_deduction_factor) +
      (settings.holidays_are_paid ? summary.holidays : 0) +
      (settings.weekly_offs_are_paid ? summary.weeklyOffs : 0)
  );

  // FIXED_30 (and similar): payable days cannot exceed salary divisor
  if (settings.salary_divisor_type === "FIXED_30") {
    payableDays = money(Math.min(divisor, payableDays));
  }

  const earnings: CalculatedPayroll["earnings"] = [
    { category: "BASIC", label: "Basic Salary", amount: basic },
    ...(hra > 0 ? [{ category: "HRA", label: "HRA", amount: hra }] : []),
    ...(otherAllowances > 0
      ? [{ category: "ALLOWANCE", label: "Other Allowances", amount: otherAllowances }]
      : []),
    ...(extras?.manualEarnings || []),
  ];

  const deductions: CalculatedPayroll["deductions"] = [];

  // Itemized LOP components (amounts use exact per-day rate, rounded per line)
  if (unpaidLeaveDays > 0) {
    deductions.push({
      category: "UNPAID_LEAVE",
      label: "Unpaid Leave",
      amount: money(unpaidLeaveDays * perDayExact),
      reason: `${unpaidLeaveDays} unpaid leave day(s)`,
    });
  }
  if (absentDays > 0) {
    deductions.push({
      category: "ABSENCE",
      label: "Absent Days (unpaid)",
      amount: money(absentDays * perDayExact),
      reason: `${absentDays} day(s) without approved leave (import/manual absent or no punch)`,
    });
  }
  if (halfDays > 0 && settings.half_day_deduction_factor > 0) {
    deductions.push({
      category: "HALF_DAY",
      label: "Half Day Deduction",
      amount: money(halfDays * perDayExact * settings.half_day_deduction_factor),
      reason: `${halfDays} half day(s) @ ${settings.half_day_deduction_factor * 100}%`,
    });
  }
  if (wfhDays > 0 && wfhDeductionFactor > 0) {
    deductions.push({
      category: "WORK_FROM_HOME",
      label: "Work From Home Deduction",
      amount: money(wfhDays * perDayExact * wfhDeductionFactor),
      reason: `${wfhDays} WFH day(s) @ ${wfhPayPercent}% salary paid (${money(wfhDeductionFactor * 100)}% deducted)`,
    });
  }
  if (!settings.holidays_are_paid && summary.holidays > 0) {
    deductions.push({
      category: "UNPAID_LEAVE",
      label: "Unpaid Public Holiday",
      amount: money(summary.holidays * perDayExact),
      reason: `${summary.holidays} public holiday(s) unpaid per policy`,
    });
  }
  if (!settings.weekly_offs_are_paid && summary.weeklyOffs > 0) {
    deductions.push({
      category: "UNPAID_LEAVE",
      label: "Unpaid Week Off",
      amount: money(summary.weeklyOffs * perDayExact),
      reason: `${summary.weeklyOffs} week off day(s) unpaid per policy`,
    });
  }

  if (
    settings.late_penalty_amount > 0 &&
    summary.lateArrivals > settings.late_penalty_after_count
  ) {
    const lateCount = summary.lateArrivals - settings.late_penalty_after_count;
    deductions.push({
      category: "LATE_PENALTY",
      label: "Late Arrival Penalty",
      amount: money(lateCount * settings.late_penalty_amount),
      reason: `${lateCount} late arrival(s) beyond allowance`,
    });
  }

  if (settings.early_departure_penalty_amount > 0 && summary.earlyDepartures > 0) {
    deductions.push({
      category: "EARLY_DEPARTURE",
      label: "Early Departure Penalty",
      amount: money(summary.earlyDepartures * settings.early_departure_penalty_amount),
      reason: `${summary.earlyDepartures} early departure(s)`,
    });
  }

  // Advance recovery
  for (const adv of advances) {
    const recovery = money(
      Math.min(Number(adv.recoveryPerMonth) || Number(adv.remainingAmount), Number(adv.remainingAmount))
    );
    if (recovery > 0) {
      deductions.push({
        category: "SALARY_ADVANCE",
        label: "Salary Advance Recovery",
        amount: recovery,
        reason: `Advance #${adv.id}`,
      });
    }
  }

  // Loan installments
  for (const loan of loans) {
    const installment = money(
      Math.min(Number(loan.installmentAmount), Number(loan.remainingAmount))
    );
    if (installment > 0) {
      deductions.push({
        category: "LOAN_INSTALLMENT",
        label: "Loan Installment",
        amount: installment,
        reason: `Loan #${loan.id}`,
      });
    }
  }

  // Statutory deductions
  if (settings.pf_enabled && settings.pf_employee_percent > 0) {
    const pfBase = Math.min(basic, 15000);
    deductions.push({
      category: "PROVIDENT_FUND",
      label: "Provident Fund",
      amount: money((pfBase * settings.pf_employee_percent) / 100),
      reason: `PF @ ${settings.pf_employee_percent}% on applicable basic`,
    });
  }

  if (
    settings.esi_enabled &&
    settings.esi_employee_percent > 0 &&
    gross <= settings.esi_wage_ceiling
  ) {
    deductions.push({
      category: "ESI",
      label: "ESI",
      amount: money((gross * settings.esi_employee_percent) / 100),
      reason: `ESI @ ${settings.esi_employee_percent}%`,
    });
  }

  if (
    settings.professional_tax_amount > 0 &&
    gross >= settings.professional_tax_threshold
  ) {
    deductions.push({
      category: "PROFESSIONAL_TAX",
      label: "Professional Tax",
      amount: money(settings.professional_tax_amount),
      reason: "Professional tax as configured",
    });
  }

  if (extras?.manualDeductions?.length) {
    deductions.push(...extras.manualDeductions);
  }

  const attendanceCategories = new Set([
    "UNPAID_LEAVE",
    "ABSENCE",
    "HALF_DAY",
    "LATE_PENALTY",
    "EARLY_DEPARTURE",
    "WORK_FROM_HOME",
    "SHORT_LEAVE",
  ]);

  const bonusEarnings = money(
    earnings
      .filter((e) => !["BASIC", "HRA", "ALLOWANCE"].includes(e.category))
      .reduce((s, d) => s + d.amount, 0)
  );

  // Authoritative attendance pay from payable days (avoids per-line rounding drift)
  const attendancePay = money((gross * payableDays) / divisor);
  const lopAmount = money(Math.max(0, gross - attendancePay));

  // Reconcile itemized LOP lines to exact lopAmount so net matches payable-days payout
  const penaltyCategories = new Set(["LATE_PENALTY", "EARLY_DEPARTURE"]);
  const lopLines = deductions.filter(
    (d) => attendanceCategories.has(d.category) && !penaltyCategories.has(d.category)
  );
  const itemizedLop = money(lopLines.reduce((s, d) => s + d.amount, 0));
  if (lopLines.length && Math.abs(itemizedLop - lopAmount) >= 0.01) {
    const drift = money(lopAmount - itemizedLop);
    // Adjust the largest LOP line so totals reconcile
    const primary = [...lopLines].sort((a, b) => b.amount - a.amount)[0];
    primary.amount = money(Math.max(0, primary.amount + drift));
  } else if (!lopLines.length && lopAmount > 0) {
    deductions.unshift({
      category: "ABSENCE",
      label: "Loss of Pay",
      amount: lopAmount,
      reason: `${money(divisor - payableDays)} unpaid day(s) vs divisor ${divisor}`,
    });
  }

  const attendanceDeductions = money(
    deductions.filter((d) => attendanceCategories.has(d.category)).reduce((s, d) => s + d.amount, 0)
  );
  const otherDeductions = money(
    deductions.filter((d) => !attendanceCategories.has(d.category)).reduce((s, d) => s + d.amount, 0)
  );
  const totalEarnings = money(gross + bonusEarnings);
  const totalDeductions = money(attendanceDeductions + otherDeductions);
  // After LOP reconciliation: Net = Gross + Bonuses − Attendance Deductions − Other Deductions
  // which equals (Gross × Payable ÷ Divisor) + Bonuses − Penalties − Other Deductions
  const netSalary = money(Math.max(0, totalEarnings - totalDeductions));

  const snapshot = {
    settings,
    summary,
    wfhDays,
    wfhPayPercent,
    attendancePay,
    lopAmount,
    formula:
      "Approved leave = paid; ABSENT/import/no approved leave = unpaid LOP. Payable = present(excl. WFH) + WFH×% + approved leave + half×(1−factor) + paid holidays/week-offs; Net = (Gross × Payable ÷ Divisor) + Bonuses − Penalties − Other Deductions",
    calculatedAt: new Date().toISOString(),
  };

  return {
    employeeId,
    year,
    month,
    salaryId: salary.id,
    totalCalendarDays: summary.totalCalendarDays,
    totalWorkingDays: summary.totalWorkingDays,
    payableDays,
    presentDays,
    paidLeaveDays,
    unpaidLeaveDays,
    halfDays,
    absentDays,
    holidays: summary.holidays,
    weeklyOffs: summary.weeklyOffs,
    lateArrivals: summary.lateArrivals,
    salaryDivisor: divisor,
    perDaySalary: perDay,
    basicSalary: basic,
    hra,
    otherAllowances,
    grossSalary: gross,
    attendanceDeductions,
    otherDeductions,
    totalEarnings,
    totalDeductions,
    netSalary,
    earnings,
    deductions,
    snapshot,
  };
}

export async function writePayrollAudit(
  payrollId: number | null,
  userId: number | null,
  action: string,
  details?: object
) {
  await prisma.payrollAuditLog.create({
    data: {
      payrollId,
      userId,
      action,
      details: details as object | undefined,
    },
  });
}

export function maskBankAccount(account?: string | null) {
  if (!account) return null;
  if (account.length <= 4) return "****";
  return `${"*".repeat(Math.max(0, account.length - 4))}${account.slice(-4)}`;
}
