/**
 * Seed Company Leave Policy (Ekrocx).
 * Usage: node scripts/seed-leave-policy.js
 */
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

const defaultRules = {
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

const holidays2023_24 = [
  { name: "Independence Day", date: "2023-08-15" },
  { name: "Gandhi Jayanti", date: "2023-10-02" },
  { name: "Diwali", date: "2023-11-10" },
  { name: "Diwali", date: "2023-11-11" },
  { name: "Diwali", date: "2023-11-12" },
  { name: "Diwali", date: "2023-11-13" },
  { name: "Diwali", date: "2023-11-14" },
  { name: "New Year", date: "2024-01-01" },
  { name: "Republic Day", date: "2024-01-26" },
  { name: "Holi", date: "2024-03-25" },
];

function utcDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function getLeaveYearKey(date = new Date()) {
  const month = date.getUTCMonth() + 1;
  const year = date.getUTCFullYear();
  if (month >= 4) return `${year}-${year + 1}`;
  return `${year - 1}-${year}`;
}

async function upsertLeaveTypes() {
  const types = [
    {
      name: "Casual Leave",
      code: "CL",
      annualAllocation: 12,
      isPaid: true,
      carryForward: false,
      description: "Casual leave — 3 days per quarter (12 annual)",
    },
    {
      name: "Medical Leave",
      code: "ML",
      annualAllocation: 4,
      isPaid: true,
      carryForward: false,
      description: "Medical leave — 1 day per quarter (4 annual)",
    },
    {
      name: "Sandwich Leave",
      code: "SWL",
      annualAllocation: 4,
      isPaid: true,
      carryForward: false,
      description: "Sandwich leave for weekly offs between leave dates — 1 per quarter (4 annual)",
    },
  ];

  for (const lt of types) {
    await prisma.leaveType.upsert({
      where: { code: lt.code },
      update: {
        name: lt.name,
        annualAllocation: lt.annualAllocation,
        isPaid: lt.isPaid,
        carryForward: lt.carryForward,
        description: lt.description,
        isActive: true,
      },
      create: lt,
    });
    console.log(`Leave type upserted: ${lt.code}`);
  }

  // Sick Leave uses SK (not SL) — SL is reserved for Short Leave in attendance matrix
  const sickLegacy = await prisma.leaveType.findUnique({ where: { code: "SL" } });
  if (sickLegacy && /sick/i.test(sickLegacy.name)) {
    await prisma.leaveType.update({
      where: { id: sickLegacy.id },
      data: {
        code: "SK",
        description:
          sickLegacy.description ||
          "Sick Leave (code SK; prefer Medical Leave ML for company policy)",
      },
    });
  }
  const sick = await prisma.leaveType.findUnique({ where: { code: "SK" } });
  if (sick) {
    await prisma.leaveType.update({
      where: { id: sick.id },
      data: {
        description:
          sick.description ||
          "Sick Leave (code SK; prefer Medical Leave ML for company policy)",
      },
    });
  }
}

async function seedHistoricalPolicy() {
  const leaveYearKey = "2023-2024";
  let policy = await prisma.companyLeavePolicy.findFirst({
    where: { leaveYearKey, version: "2023-24" },
  });

  if (!policy) {
    policy = await prisma.companyLeavePolicy.create({
      data: {
        companyName: "Ekrocx Technologies",
        name: "Ekrocx Leave Policy 2023-24",
        version: "2023-24",
        leaveYearKey,
        effectiveFrom: utcDate("2023-04-01"),
        effectiveTo: utcDate("2024-03-31"),
        status: "ARCHIVED",
        pdfPath: "uploads/policies/ekrocx-leave-policy-2023-2024.pdf".replace(
          /^uploads\//,
          ""
        ),
        notes: "Historical Ekrocx leave policy (PDF). Holidays apply only to 2023-24.",
        rules: { create: { rules: defaultRules } },
      },
    });
    console.log(`Created archived policy ${policy.id} for ${leaveYearKey}`);
  } else {
    await prisma.companyLeavePolicy.update({
      where: { id: policy.id },
      data: {
        status: "ARCHIVED",
        pdfPath: "policies/ekrocx-leave-policy-2023-2024.pdf",
        notes: "Historical Ekrocx leave policy (PDF). Holidays apply only to 2023-24.",
      },
    });
    await prisma.leavePolicyRule.upsert({
      where: { policyId: policy.id },
      create: { policyId: policy.id, rules: defaultRules },
      update: { rules: defaultRules },
    });
    console.log(`Updated archived policy ${policy.id} for ${leaveYearKey}`);
  }

  // Ensure pdf path is relative to uploads root
  if (policy.pdfPath && policy.pdfPath.startsWith("uploads/")) {
    await prisma.companyLeavePolicy.update({
      where: { id: policy.id },
      data: { pdfPath: policy.pdfPath.replace(/^uploads\//, "") },
    });
  } else if (!policy.pdfPath || !policy.pdfPath.includes("ekrocx-leave-policy")) {
    await prisma.companyLeavePolicy.update({
      where: { id: policy.id },
      data: { pdfPath: "policies/ekrocx-leave-policy-2023-2024.pdf" },
    });
  }

  for (const h of holidays2023_24) {
    await prisma.holiday.upsert({
      where: { date: utcDate(h.date) },
      update: {
        name: h.name,
        leaveYearKey,
        policyId: policy.id,
        description: `Historical holiday for leave year ${leaveYearKey} (do not reuse for future years)`,
      },
      create: {
        name: h.name,
        date: utcDate(h.date),
        leaveYearKey,
        policyId: policy.id,
        description: `Historical holiday for leave year ${leaveYearKey} (do not reuse for future years)`,
      },
    });
  }
  console.log(`Seeded ${holidays2023_24.length} historical holidays for 2023-24`);

  return policy;
}

async function seedCurrentPolicy() {
  const leaveYearKey = "2026-2027";
  const existingActive = await prisma.companyLeavePolicy.findFirst({
    where: { status: "ACTIVE" },
  });

  let policy = await prisma.companyLeavePolicy.findFirst({
    where: { leaveYearKey, version: "2026-27" },
  });

  const status = existingActive && existingActive.leaveYearKey !== leaveYearKey ? "DRAFT" : "ACTIVE";

  if (!policy) {
    if (status === "ACTIVE" && existingActive) {
      await prisma.companyLeavePolicy.update({
        where: { id: existingActive.id },
        data: { status: "ARCHIVED" },
      });
    }
    policy = await prisma.companyLeavePolicy.create({
      data: {
        companyName: "Ekrocx Technologies",
        name: "Ekrocx Leave Policy 2026-27",
        version: "2026-27",
        leaveYearKey,
        effectiveFrom: utcDate("2026-04-01"),
        effectiveTo: utcDate("2027-03-31"),
        status,
        notes: "Draft/active policy for 2026-27 leave year (same rules as 2023-24 PDF). Confirm with HR.",
        rules: { create: { rules: defaultRules } },
      },
    });
    console.log(`Created ${status} policy ${policy.id} for ${leaveYearKey}`);
  } else {
    await prisma.leavePolicyRule.upsert({
      where: { policyId: policy.id },
      create: { policyId: policy.id, rules: defaultRules },
      update: { rules: defaultRules },
    });
    if (status === "ACTIVE" && policy.status !== "ACTIVE") {
      await prisma.companyLeavePolicy.updateMany({
        where: { status: "ACTIVE", id: { not: policy.id } },
        data: { status: "ARCHIVED" },
      });
      await prisma.companyLeavePolicy.update({
        where: { id: policy.id },
        data: { status: "ACTIVE" },
      });
    }
    console.log(`Updated policy ${policy.id} for ${leaveYearKey} (status=${status})`);
  }

  return policy;
}

async function allocateBalances(leaveYearKey) {
  const year = parseInt(leaveYearKey.split("-")[0], 10);
  const types = await prisma.leaveType.findMany({
    where: { code: { in: ["CL", "ML", "SWL"] }, isActive: true },
  });
  const employees = await prisma.employee.findMany({
    where: { deletedAt: null, employmentStatus: "ACTIVE" },
  });

  const qMap = { CL: 3, ML: 1, SWL: 1 };
  const annualMap = { CL: 12, ML: 4, SWL: 4 };

  let count = 0;
  for (const emp of employees) {
    for (const lt of types) {
      const q = qMap[lt.code] ?? 0;
      const annual = annualMap[lt.code] ?? lt.annualAllocation;

      await prisma.leaveAllocation.upsert({
        where: {
          employeeId_leaveTypeId_leaveYearKey: {
            employeeId: emp.id,
            leaveTypeId: lt.id,
            leaveYearKey,
          },
        },
        update: { q1: q, q2: q, q3: q, q4: q, annualTotal: annual, year },
        create: {
          employeeId: emp.id,
          leaveTypeId: lt.id,
          leaveYearKey,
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
            employeeId: emp.id,
            leaveTypeId: lt.id,
            year,
          },
        },
        update: {
          leaveYearKey,
          allocated: annual,
          q1Allocated: q,
          q2Allocated: q,
          q3Allocated: q,
          q4Allocated: q,
        },
        create: {
          employeeId: emp.id,
          leaveTypeId: lt.id,
          year,
          leaveYearKey,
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
      count += 1;
    }
  }
  console.log(`Allocated balances/allocations for ${employees.length} employees (${count} rows)`);
}

async function seedPayrollWfhSetting() {
  await prisma.payrollSetting.upsert({
    where: { key: "wfh_salary_percent" },
    update: { value: 50 },
    create: { key: "wfh_salary_percent", value: 50 },
  });
  console.log("Payroll setting wfh_salary_percent=50 upserted");
}

async function main() {
  console.log("Seeding leave policy...");
  await upsertLeaveTypes();
  await seedHistoricalPolicy();
  const current = await seedCurrentPolicy();
  const allocateKey = current.leaveYearKey || getLeaveYearKey();
  await allocateBalances(allocateKey);
  await seedPayrollWfhSetting();
  console.log("Done.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
