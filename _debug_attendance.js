const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();

(async () => {
  const employees = await p.employee.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      lastName: true,
      employmentStatus: true,
    },
    take: 30,
  });
  console.log("EMPLOYEES_COUNT", employees.length);
  console.log(JSON.stringify(employees, null, 2));

  const attendance = await p.attendance.findMany({
    orderBy: { id: "desc" },
    take: 10,
    include: {
      employee: {
        select: { id: true, employeeCode: true, firstName: true, lastName: true },
      },
    },
  });
  console.log("ATTENDANCE_COUNT", attendance.length);
  console.log(JSON.stringify(attendance, null, 2));

  await p.$disconnect();
})().catch(async (e) => {
  console.error(e);
  await p.$disconnect();
  process.exit(1);
});
