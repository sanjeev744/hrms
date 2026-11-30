import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { fullName } from "./utils";
import { createNotification } from "./notifications";

export type CelebrationOffset = 0 | 1 | 2;

const DEFAULT_TZ = "Asia/Kolkata";

export async function getNotificationSettings() {
  const rows = await prisma.notificationSetting.findMany();
  const map: Record<string, unknown> = {
    timezone: DEFAULT_TZ,
    birthday_enabled: true,
    anniversary_enabled: true,
    feb29_policy: "FEB_28",
    notify_offsets: [2, 1, 0],
    last_scheduler_run: null,
  };
  for (const row of rows) {
    const val = row.value as unknown;
    map[row.key] =
      val && typeof val === "object" && "value" in (val as object)
        ? (val as { value: unknown }).value
        : val;
  }
  return map as {
    timezone: string;
    birthday_enabled: boolean;
    anniversary_enabled: boolean;
    feb29_policy: "FEB_28" | "MAR_01" | "SKIP";
    notify_offsets: number[];
    last_scheduler_run: string | null;
  };
}

export async function setNotificationSetting(key: string, value: unknown) {
  return prisma.notificationSetting.upsert({
    where: { key },
    create: { key, value: value as object },
    update: { value: value as object },
  });
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function todayInTimezone(tz = DEFAULT_TZ) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  const d = Number(parts.find((p) => p.type === "day")?.value);
  return { year: y, month: m, day: d, iso: `${y}-${pad(m)}-${pad(d)}` };
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function addDays(base: { year: number; month: number; day: number }, delta: number) {
  const dt = new Date(Date.UTC(base.year, base.month - 1, base.day + delta));
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
    iso: `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`,
  };
}

/** Resolve birthday/anniversary occurrence date for a given year. */
export function occurrenceForYear(
  source: Date,
  year: number,
  feb29Policy: "FEB_28" | "MAR_01" | "SKIP" = "FEB_28"
): { year: number; month: number; day: number; iso: string } | null {
  const month = source.getUTCMonth() + 1;
  const day = source.getUTCDate();
  if (month === 2 && day === 29) {
    const leap = daysInMonth(year, 2) === 29;
    if (leap) return { year, month: 2, day: 29, iso: `${year}-02-29` };
    if (feb29Policy === "SKIP") return null;
    if (feb29Policy === "MAR_01") return { year, month: 3, day: 1, iso: `${year}-03-01` };
    return { year, month: 2, day: 28, iso: `${year}-02-28` };
  }
  const dim = daysInMonth(year, month);
  const safeDay = Math.min(day, dim);
  return {
    year,
    month,
    day: safeDay,
    iso: `${year}-${pad(month)}-${pad(safeDay)}`,
  };
}

function formatMonthDay(month: number, day: number) {
  return new Date(Date.UTC(2000, month - 1, day)).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function birthdayMessage(name: string, offset: CelebrationOffset) {
  if (offset === 2) {
    return {
      title: "Upcoming Birthday",
      message: `Upcoming Birthday: ${name}'s birthday is in 2 days!`,
    };
  }
  if (offset === 1) {
    return {
      title: "Birthday Tomorrow",
      message: `Tomorrow is ${name}'s birthday!`,
    };
  }
  return {
    title: "Birthday Today",
    message: `Today is ${name}'s birthday. Wish them a Happy Birthday!`,
  };
}

function anniversaryMessage(name: string, years: number, offset: CelebrationOffset) {
  if (offset === 2) {
    return {
      title: "Upcoming Work Anniversary",
      message: `${name}'s work anniversary is in 2 days (${years} year${years === 1 ? "" : "s"})!`,
    };
  }
  if (offset === 1) {
    return {
      title: "Work Anniversary Tomorrow",
      message: `Tomorrow ${name} completes ${years} year${years === 1 ? "" : "s"} with the company!`,
    };
  }
  return {
    title: "Work Anniversary Today",
    message: `Congratulations! ${name} completes ${years} year${years === 1 ? "" : "s"} with the company today!`,
  };
}

async function recipientUserIds(excludeUserId?: number | null) {
  const users = await prisma.user.findMany({
    where: { isActive: true, deletedAt: null },
    select: { id: true },
  });
  return users.map((u) => u.id).filter((id) => id !== excludeUserId);
}

async function createScheduledNotifications(params: {
  scheduleKeyBase: string;
  type: string;
  title: string;
  message: string;
  relatedEmployeeId: number;
  eventDateIso: string;
  offsetDays: number;
  excludeUserId?: number | null;
  meta?: Record<string, unknown>;
  link?: string;
}) {
  const scheduleKey = `${params.scheduleKeyBase}:ALL`;
  const existing = await prisma.notificationSchedule.findUnique({
    where: { scheduleKey },
  });
  if (existing) return { created: 0, skipped: true };

  const recipients = await recipientUserIds(params.excludeUserId);
  if (!recipients.length) return { created: 0, skipped: false };

  const eventDate = new Date(`${params.eventDateIso}T00:00:00.000Z`);

  await prisma.$transaction([
    prisma.notificationSchedule.create({
      data: {
        scheduleKey,
        type: params.type,
        relatedEmployeeId: params.relatedEmployeeId,
        eventDate,
        offsetDays: params.offsetDays,
        status: "GENERATED",
      },
    }),
    prisma.notification.createMany({
      data: recipients.map((userId) => ({
        userId,
        title: params.title,
        message: params.message,
        type: params.type,
        link: params.link || "/notifications",
        relatedEmployeeId: params.relatedEmployeeId,
        eventDate,
        scheduleKey: `${params.scheduleKeyBase}:U${userId}`,
        meta: (params.meta as Prisma.InputJsonValue) || undefined,
      })),
      skipDuplicates: true,
    }),
  ]);

  return { created: recipients.length, skipped: false };
}

export async function runCelebrationScheduler(force = false) {
  const settings = await getNotificationSettings();
  const tz = settings.timezone || DEFAULT_TZ;
  const today = todayInTimezone(tz);

  if (!force && settings.last_scheduler_run === today.iso) {
    return { ok: true, skipped: true, date: today.iso, created: 0 };
  }

  const offsets = (settings.notify_offsets?.length
    ? settings.notify_offsets
    : [2, 1, 0]
  ).filter((n): n is CelebrationOffset => n === 0 || n === 1 || n === 2);

  const employees = await prisma.employee.findMany({
    where: {
      deletedAt: null,
      employmentStatus: "ACTIVE",
      user: { isActive: true, deletedAt: null },
    },
    include: {
      department: true,
      user: { select: { id: true } },
    },
  });

  let created = 0;

  for (const emp of employees) {
    const name = fullName(emp.firstName, emp.lastName);

    if (settings.birthday_enabled !== false && emp.dateOfBirth) {
      for (const offset of offsets) {
        const target = addDays(today, offset);
        // birthday this calendar year matching target month/day
        const occ = occurrenceForYear(
          emp.dateOfBirth,
          target.year,
          settings.feb29_policy || "FEB_28"
        );
        if (!occ) continue;
        if (occ.month !== target.month || occ.day !== target.day) continue;

        const msg = birthdayMessage(name, offset);
        const keyBase = `BIRTHDAY:${emp.id}:${occ.iso}:D${offset}`;
        const result = await createScheduledNotifications({
          scheduleKeyBase: keyBase,
          type: "BIRTHDAY",
          title: msg.title,
          message: msg.message,
          relatedEmployeeId: emp.id,
          eventDateIso: occ.iso,
          offsetDays: offset,
          // Birthday person gets the wishes popup instead of a self-reminder
          excludeUserId: offset === 0 ? emp.user.id : null,
          meta: {
            employeeName: name,
            department: emp.department?.name || null,
            profileImage: emp.profileImage || null,
            monthDay: formatMonthDay(occ.month, occ.day),
            offsetDays: offset,
          },
          link: "/notifications?type=BIRTHDAY",
        });
        created += result.created;
      }
    }

    if (settings.anniversary_enabled !== false && emp.joiningDate) {
      for (const offset of offsets) {
        const target = addDays(today, offset);
        const occ = occurrenceForYear(
          emp.joiningDate,
          target.year,
          settings.feb29_policy || "FEB_28"
        );
        if (!occ) continue;
        if (occ.month !== target.month || occ.day !== target.day) continue;

        const joinYear = emp.joiningDate.getUTCFullYear();
        const years = occ.year - joinYear;
        if (years <= 0) continue;

        const msg = anniversaryMessage(name, years, offset);
        const keyBase = `ANNIVERSARY:${emp.id}:${occ.iso}:D${offset}`;
        const result = await createScheduledNotifications({
          scheduleKeyBase: keyBase,
          type: "ANNIVERSARY",
          title: msg.title,
          message: msg.message,
          relatedEmployeeId: emp.id,
          eventDateIso: occ.iso,
          offsetDays: offset,
          meta: {
            employeeName: name,
            department: emp.department?.name || null,
            profileImage: emp.profileImage || null,
            years,
            offsetDays: offset,
          },
          link: "/notifications?type=ANNIVERSARY",
        });
        created += result.created;
      }
    }
  }

  await setNotificationSetting("last_scheduler_run", today.iso);
  return { ok: true, skipped: false, date: today.iso, created };
}

export async function getTodaysBirthdays() {
  const settings = await getNotificationSettings();
  const today = todayInTimezone(settings.timezone || DEFAULT_TZ);
  const employees = await prisma.employee.findMany({
    where: {
      deletedAt: null,
      employmentStatus: "ACTIVE",
      dateOfBirth: { not: null },
      user: { isActive: true, deletedAt: null },
    },
    include: { department: true, designation: true },
  });

  return employees
    .filter((emp) => {
      if (!emp.dateOfBirth) return false;
      const occ = occurrenceForYear(
        emp.dateOfBirth,
        today.year,
        settings.feb29_policy || "FEB_28"
      );
      return !!occ && occ.month === today.month && occ.day === today.day;
    })
    .map((emp) => ({
      id: emp.id,
      employeeCode: emp.employeeCode,
      firstName: emp.firstName,
      lastName: emp.lastName,
      name: fullName(emp.firstName, emp.lastName),
      profileImage: emp.profileImage,
      department: emp.department?.name || null,
      designation: emp.designation?.name || null,
      birthdayLabel: formatMonthDay(today.month, today.day),
    }));
}

export async function getUpcomingCelebrations(days = 7) {
  const settings = await getNotificationSettings();
  const today = todayInTimezone(settings.timezone || DEFAULT_TZ);
  const employees = await prisma.employee.findMany({
    where: {
      deletedAt: null,
      employmentStatus: "ACTIVE",
      user: { isActive: true, deletedAt: null },
    },
    include: { department: true },
  });

  const items: Array<{
    type: "BIRTHDAY" | "ANNIVERSARY";
    employeeId: number;
    name: string;
    profileImage: string | null;
    department: string | null;
    eventLabel: string;
    daysUntil: number;
    years?: number;
  }> = [];

  for (let offset = 0; offset <= days; offset++) {
    const target = addDays(today, offset);
    for (const emp of employees) {
      const name = fullName(emp.firstName, emp.lastName);
      if (emp.dateOfBirth) {
        const occ = occurrenceForYear(
          emp.dateOfBirth,
          target.year,
          settings.feb29_policy || "FEB_28"
        );
        if (occ && occ.month === target.month && occ.day === target.day) {
          items.push({
            type: "BIRTHDAY",
            employeeId: emp.id,
            name,
            profileImage: emp.profileImage,
            department: emp.department?.name || null,
            eventLabel: formatMonthDay(occ.month, occ.day),
            daysUntil: offset,
          });
        }
      }
      if (emp.joiningDate) {
        const occ = occurrenceForYear(
          emp.joiningDate,
          target.year,
          settings.feb29_policy || "FEB_28"
        );
        if (occ && occ.month === target.month && occ.day === target.day) {
          const years = occ.year - emp.joiningDate.getUTCFullYear();
          if (years > 0) {
            items.push({
              type: "ANNIVERSARY",
              employeeId: emp.id,
              name,
              profileImage: emp.profileImage,
              department: emp.department?.name || null,
              eventLabel: formatMonthDay(occ.month, occ.day),
              daysUntil: offset,
              years,
            });
          }
        }
      }
    }
  }

  return items;
}

export async function sendCelebrationWish(params: {
  fromUserId: number;
  toEmployeeId: number;
  message: string;
  wishType?: "BIRTHDAY" | "ANNIVERSARY";
}) {
  const wishType = params.wishType || "BIRTHDAY";
  const year = todayInTimezone().year;
  const employee = await prisma.employee.findFirst({
    where: { id: params.toEmployeeId, deletedAt: null },
    include: { user: true },
  });
  if (!employee) throw new Error("Employee not found");

  const message = params.message.trim();
  if (message.length < 3) throw new Error("Wish message is too short");

  try {
    const wish = await prisma.birthdayWish.create({
      data: {
        fromUserId: params.fromUserId,
        toEmployeeId: params.toEmployeeId,
        message,
        wishType,
        eventYear: year,
      },
    });

    if (employee.userId) {
      const sender = await prisma.user.findUnique({
        where: { id: params.fromUserId },
        include: { employee: true },
      });
      const senderName = sender?.employee
        ? fullName(sender.employee.firstName, sender.employee.lastName)
        : sender?.email || "A colleague";

      await createNotification({
        userId: employee.userId,
        title: wishType === "ANNIVERSARY" ? "Anniversary Wishes" : "Birthday Wishes",
        message: `${senderName} sent you wishes: "${message}"`,
        type: wishType === "ANNIVERSARY" ? "ANNIVERSARY_WISH" : "BIRTHDAY_WISH",
        link: "/notifications",
      });
    }

    return wish;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "P2002") {
      throw new Error("You already sent wishes to this employee today/this year.");
    }
    throw err;
  }
}
