/**
 * Ensures sample employees have DOB / joining dates for celebration testing.
 * Sets one employee birthday to today (month/day) without exposing year in UI.
 */
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();

  const employees = await prisma.employee.findMany({
    where: { deletedAt: null },
    orderBy: { id: "asc" },
    take: 5,
  });

  if (!employees.length) {
    console.log("No employees found");
    return;
  }

  // First employee: birthday today (year kept private in notifications)
  await prisma.employee.update({
    where: { id: employees[0].id },
    data: {
      dateOfBirth: new Date(Date.UTC(1990, m, d)),
    },
  });

  if (employees[1]) {
    // Second: birthday in 2 days
    const t = new Date(Date.UTC(y, m, d + 2));
    await prisma.employee.update({
      where: { id: employees[1].id },
      data: {
        dateOfBirth: new Date(Date.UTC(1992, t.getUTCMonth(), t.getUTCDate())),
      },
    });
  }

  if (employees[2]) {
    // Third: work anniversary today (joined 3 years ago today)
    await prisma.employee.update({
      where: { id: employees[2].id },
      data: {
        joiningDate: new Date(Date.UTC(y - 3, m, d)),
      },
    });
  }

  console.log("Celebration sample dates updated for", employees.length, "employees");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
