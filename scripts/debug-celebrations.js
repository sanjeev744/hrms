const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

function pad(n) {
  return String(n).padStart(2, "0");
}

function todayInTimezone(tz = "Asia/Kolkata") {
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

function occ(source, year) {
  const month = source.getUTCMonth() + 1;
  const day = source.getUTCDate();
  const localMonth = source.getMonth() + 1;
  const localDay = source.getDate();
  return { utc: `${month}-${day}`, local: `${localMonth}-${localDay}`, raw: source };
}

async function main() {
  const t = todayInTimezone();
  console.log("today", t);
  const emps = await prisma.employee.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      firstName: true,
      dateOfBirth: true,
      joiningDate: true,
      employmentStatus: true,
      user: { select: { id: true, isActive: true } },
    },
  });
  for (const e of emps) {
    console.log({
      id: e.id,
      name: e.firstName,
      status: e.employmentStatus,
      dob: e.dateOfBirth,
      dobParts: e.dateOfBirth ? occ(e.dateOfBirth, t.year) : null,
      join: e.joiningDate,
      user: e.user,
    });
  }
  console.log("schedules", await prisma.notificationSchedule.count());
  console.log("notifications", await prisma.notification.count());
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
