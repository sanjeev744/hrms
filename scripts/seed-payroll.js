const { PrismaClient } = require("@prisma/client");

async function main() {
  const prisma = new PrismaClient();

  const settings = [
    ["salary_divisor_type", "FIXED_30"],
    ["late_penalty_amount", 200],
    ["late_penalty_after_count", 3],
    ["early_departure_penalty_amount", 0],
    ["half_day_deduction_factor", 0.5],
    ["holidays_are_paid", true],
    ["weekly_offs_are_paid", true],
    ["pf_enabled", false],
    ["pf_employee_percent", 12],
    ["esi_enabled", false],
    ["esi_employee_percent", 0.75],
    ["esi_wage_ceiling", 21000],
    ["professional_tax_amount", 0],
    ["professional_tax_threshold", 0],
    ["wfh_salary_percent", 50],
  ];

  for (const [key, value] of settings) {
    await prisma.payrollSetting.upsert({
      where: { key },
      update: { value },
      create: { key, value },
    });
  }

  const employees = await prisma.employee.findMany({
    where: { deletedAt: null, employmentStatus: "ACTIVE" },
    orderBy: { id: "asc" },
  });

  const salaryMap = {
    1: { basic: 40000, hra: 10000, other: 5000 },
    2: { basic: 35000, hra: 8000, other: 4000 },
    3: { basic: 25000, hra: 5000, other: 2000 },
  };

  for (const emp of employees) {
    const existing = await prisma.employeeSalary.findFirst({
      where: { employeeId: emp.id, status: "ACTIVE" },
    });
    if (existing) continue;

    const cfg = salaryMap[emp.id] || { basic: 20000, hra: 4000, other: 1000 };
    const gross = cfg.basic + cfg.hra + cfg.other;
    await prisma.employeeSalary.create({
      data: {
        employeeId: emp.id,
        basicSalary: cfg.basic,
        hra: cfg.hra,
        otherAllowances: cfg.other,
        grossSalary: gross,
        effectiveFrom: emp.joiningDate,
        paymentMethod: "BANK_TRANSFER",
        bankName: "Demo Bank",
        bankAccountNo: `XXXXXX${String(1000 + emp.id)}`,
        bankIfsc: "DEMO0001234",
        bankAccountName: `${emp.firstName} ${emp.lastName}`,
        status: "ACTIVE",
      },
    });
  }

  console.log("Payroll settings and sample salaries seeded.");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
