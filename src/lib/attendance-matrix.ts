import { getDay, startOfMonth, endOfMonth, eachDayOfInterval } from "date-fns";
import { prisma } from "./prisma";
import { fullName, toDateOnly, toDateKey } from "./utils";
import { getCompanySettings } from "./settings";
import { isWeeklyOffDay } from "./working-days";
import {
  loadSaturdayScheduleContext,
  resolveEmployeeWeeklyOff,
} from "./saturday-schedule";

/** Cell status codes used in the monthly matrix Excel. */
export type AttendanceMatrixCode =
  | "P"
  | "CL"
  | "ML"
  | "SL"
  | "HD"
  | "A"
  | "WO"
  | "PH"
  | "UL"
  | "WFH"
  | "NA"
  | string;

export type MatrixDayMeta = {
  date: Date;
  key: string;
  /** Header label e.g. "01 Mon" */
  label: string;
  dayOfWeek: number;
  isSunday: boolean;
  isWeeklyOff: boolean;
  isPublicHoliday: boolean;
  holidayName?: string;
};

export type MatrixEmployeeRow = {
  employeeId: string;
  employeeName: string;
  /** One code per calendar day in the month */
  dayCodes: AttendanceMatrixCode[];
  totalCasualLeaves: number;
  totalMedicalLeaves: number;
  totalShortLeaves: number;
  totalHalfDays: number;
  totalUnpaidLeaves: number;
  totalWorkFromHome: number;
  totalLeaveDays: number;
};

export type MonthlyAttendanceMatrixData = {
  month: number;
  year: number;
  days: MatrixDayMeta[];
  rows: MatrixEmployeeRow[];
};

function isCasualLeave(code: string, name: string) {
  const c = code.toUpperCase();
  const n = name.toLowerCase();
  return c === "CL" || n.includes("casual");
}

function isMedicalLeave(code: string, name: string) {
  const c = code.toUpperCase();
  const n = name.toLowerCase();
  // Sick leave codes: ML, SK (legacy SL mapped to medical in DB rename)
  return c === "ML" || c === "SK" || c === "SL" || n.includes("medical") || n.includes("sick");
}

function isUnpaidLeave(code: string, name: string, isPaid: boolean) {
  if (!isPaid) return true;
  const c = code.toUpperCase();
  const n = name.toLowerCase();
  return c === "UL" || n.includes("unpaid");
}

function leaveMatrixCode(code: string, name: string, isPaid: boolean): AttendanceMatrixCode {
  if (isCasualLeave(code, name)) return "CL";
  if (isMedicalLeave(code, name)) return "ML";
  if (isUnpaidLeave(code, name, isPaid)) return "UL";
  return code.toUpperCase() || "L";
}

function leaveCoversDay(leave: { startDate: Date; endDate: Date }, dayKey: string) {
  return dayKey >= toDateKey(leave.startDate) && dayKey <= toDateKey(leave.endDate);
}

function roundHalf(n: number) {
  return Number(n.toFixed(2));
}

function isEmployedOn(dayKey: string, joiningDate: Date, lastWorkingDay: Date | null | undefined) {
  const joinKey = toDateKey(joiningDate);
  if (dayKey < joinKey) return false;
  if (lastWorkingDay) {
    const endKey = toDateKey(lastWorkingDay);
    if (dayKey > endKey) return false;
  }
  return true;
}

/**
 * Build a one-row-per-employee monthly attendance matrix for Excel export.
 * Uses company Saturday/Sunday policy, public holidays, and approved leave records.
 */
export async function buildMonthlyAttendanceMatrix(options: {
  year: number;
  month: number;
  departmentId?: number | null;
  employeeId?: number | null;
}): Promise<MonthlyAttendanceMatrixData> {
  const { year, month } = options;
  const start = startOfMonth(new Date(year, month - 1, 1));
  const end = endOfMonth(start);
  const calendarDays = eachDayOfInterval({ start, end });
  const startKey = toDateOnly(start);
  const endKey = toDateOnly(end);

  const [settings, employees, holidays] = await Promise.all([
    getCompanySettings(),
    prisma.employee.findMany({
      where: {
        deletedAt: null,
        employmentStatus: "ACTIVE",
        ...(options.employeeId ? { id: options.employeeId } : {}),
        ...(options.departmentId ? { departmentId: options.departmentId } : {}),
      },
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

  // Header highlighting: Sundays + company Saturday offs (row cells use per-employee groups).
  const days: MatrixDayMeta[] = calendarDays.map((date) => {
    const key = toDateKey(date);
    const dayOfWeek = getDay(date);
    const isSunday = dayOfWeek === 0;
    const holidayName = holidayMap.get(key);
    const isPublicHoliday = !!holidayName;
    return {
      date,
      key,
      label: `${String(date.getDate()).padStart(2, "0")} ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dayOfWeek]}`,
      dayOfWeek,
      isSunday,
      isWeeklyOff: isWeeklyOffDay(date, settings),
      isPublicHoliday,
      holidayName,
    };
  });

  const attendanceByEmp = new Map<number, Map<string, (typeof attendanceRows)[number]>>();
  for (const row of attendanceRows) {
    let map = attendanceByEmp.get(row.employeeId);
    if (!map) {
      map = new Map();
      attendanceByEmp.set(row.employeeId, map);
    }
    map.set(toDateKey(row.date), row);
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

  const rows: MatrixEmployeeRow[] = [];

  for (const emp of employees) {
    const attMap = attendanceByEmp.get(emp.id) || new Map();
    const empLeaves = leavesByEmp.get(emp.id) || [];
    const shortSet = shortByEmp.get(emp.id) || new Set<string>();

    const dayCodes: AttendanceMatrixCode[] = [];
    let totalCasualLeaves = 0;
    let totalMedicalLeaves = 0;
    let totalShortLeaves = 0;
    let totalHalfDays = 0;
    let totalUnpaidLeaves = 0;
    let totalWorkFromHome = 0;
    let totalLeaveDays = 0;

    for (const day of days) {
      if (!isEmployedOn(day.key, emp.joiningDate, emp.lastWorkingDay)) {
        dayCodes.push("NA");
        continue;
      }

      // Public holiday takes visual precedence when it falls on a week off
      if (day.isPublicHoliday) {
        dayCodes.push("PH");
        continue;
      }

      const weekly = resolveEmployeeWeeklyOff(day.date, emp.id, scheduleCtx);
      if (weekly.isWeeklyOff) {
        dayCodes.push("WO");
        continue;
      }

      const dayLeaves = empLeaves.filter((l) => leaveCoversDay(l, day.key));
      const leave =
        dayLeaves.find((l) => l.dayType === "FULL_DAY") ||
        dayLeaves.find((l) => l.dayType === "HALF_DAY") ||
        dayLeaves.find((l) => l.dayType === "SHORT_LEAVE") ||
        dayLeaves[0];
      const record = attMap.get(day.key);
      const hasShortLeave =
        shortSet.has(day.key) ||
        record?.status === "SHORT_LEAVE" ||
        leave?.dayType === "SHORT_LEAVE";

      if (leave && leave.dayType !== "SHORT_LEAVE") {
        if (leave.dayType === "HALF_DAY") {
          dayCodes.push("HD");
          totalHalfDays += 0.5;
          totalLeaveDays += 0.5;
          if (isCasualLeave(leave.leaveType.code, leave.leaveType.name)) totalCasualLeaves += 0.5;
          if (isMedicalLeave(leave.leaveType.code, leave.leaveType.name)) totalMedicalLeaves += 0.5;
          if (isUnpaidLeave(leave.leaveType.code, leave.leaveType.name, leave.leaveType.isPaid)) {
            totalUnpaidLeaves += 0.5;
          }
          continue;
        }

        const code = leaveMatrixCode(
          leave.leaveType.code,
          leave.leaveType.name,
          leave.leaveType.isPaid
        );
        dayCodes.push(code);
        totalLeaveDays += 1;
        if (code === "CL") totalCasualLeaves += 1;
        if (code === "ML") totalMedicalLeaves += 1;
        if (code === "UL") totalUnpaidLeaves += 1;
        continue;
      }

      if (hasShortLeave) {
        dayCodes.push("SL");
        totalShortLeaves += 1;
        continue;
      }

      if (!record || record.status === "ABSENT") {
        dayCodes.push("A");
        continue;
      }

      if (record.status === "HALF_DAY") {
        dayCodes.push("HD");
        totalHalfDays += 0.5;
        continue;
      }

      if (record.status === "ON_LEAVE") {
        // Orphan ON_LEAVE without LeaveRequest
        dayCodes.push("UL");
        totalUnpaidLeaves += 1;
        totalLeaveDays += 1;
        continue;
      }

      if (record.status === "SHORT_LEAVE") {
        dayCodes.push("SL");
        totalShortLeaves += 1;
        continue;
      }

      if (record.status === "WORK_FROM_HOME") {
        dayCodes.push("WFH");
        totalWorkFromHome += 1;
        continue;
      }

      // PRESENT, LATE → Present
      dayCodes.push("P");
    }

    rows.push({
      employeeId: emp.employeeCode,
      employeeName: fullName(emp.firstName, emp.lastName),
      dayCodes,
      totalCasualLeaves: roundHalf(totalCasualLeaves),
      totalMedicalLeaves: roundHalf(totalMedicalLeaves),
      totalShortLeaves: totalShortLeaves,
      totalHalfDays: roundHalf(totalHalfDays),
      totalUnpaidLeaves: roundHalf(totalUnpaidLeaves),
      totalWorkFromHome: totalWorkFromHome,
      totalLeaveDays: roundHalf(totalLeaveDays),
    });
  }

  return { month, year, days, rows };
}
