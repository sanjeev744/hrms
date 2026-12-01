import { PrismaClient, RoleName } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding HR Management database...");

  const roles = [
    { name: RoleName.SUPER_ADMIN, description: "Full system access" },
    { name: RoleName.HR_MANAGER, description: "HR operations access" },
    { name: RoleName.EMPLOYEE, description: "Employee self-service access" },
  ];

  for (const role of roles) {
    await prisma.role.upsert({
      where: { name: role.name },
      update: { description: role.description },
      create: role,
    });
  }

  const roleMap = Object.fromEntries(
    (await prisma.role.findMany()).map((r) => [r.name, r.id])
  ) as Record<RoleName, number>;

  const passwordHash = await bcrypt.hash("ChangeMe@123", 12);

  const adminUser = await prisma.user.upsert({
    where: { email: "admin@hrms.local" },
    update: {},
    create: {
      email: "admin@hrms.local",
      passwordHash,
      roleId: roleMap.SUPER_ADMIN,
      mustChangePassword: true,
    },
  });

  // Migrate legacy seed emails if present
  for (const legacy of ["hr@hrms.local", "hrekrocx@gmail.com"]) {
    await prisma.user.updateMany({
      where: { email: legacy },
      data: { email: "sanjeevkambojekrocx@gmail.com" },
    });
    await prisma.employee.updateMany({
      where: { email: legacy },
      data: { email: "sanjeevkambojekrocx@gmail.com" },
    });
  }

  const hrUser = await prisma.user.upsert({
    where: { email: "sanjeevkambojekrocx@gmail.com" },
    update: {},
    create: {
      email: "sanjeevkambojekrocx@gmail.com",
      passwordHash,
      roleId: roleMap.HR_MANAGER,
      mustChangePassword: true,
    },
  });

  const empUser = await prisma.user.upsert({
    where: { email: "employee@hrms.local" },
    update: {},
    create: {
      email: "employee@hrms.local",
      passwordHash,
      roleId: roleMap.EMPLOYEE,
      mustChangePassword: true,
    },
  });

  const departments = [
    { name: "Engineering", code: "ENG" },
    { name: "Human Resources", code: "HR" },
    { name: "Finance", code: "FIN" },
    { name: "Sales", code: "SAL" },
    { name: "Operations", code: "OPS" },
  ];

  for (const dept of departments) {
    await prisma.department.upsert({
      where: { name: dept.name },
      update: { code: dept.code },
      create: dept,
    });
  }

  const eng = await prisma.department.findUniqueOrThrow({ where: { name: "Engineering" } });
  const hrDept = await prisma.department.findUniqueOrThrow({ where: { name: "Human Resources" } });

  const designations = [
    { name: "Software Engineer", departmentId: eng.id },
    { name: "Senior Software Engineer", departmentId: eng.id },
    { name: "Junior Developer", departmentId: eng.id },
    { name: "Senior Developer", departmentId: eng.id },
    { name: "Junior Designer", departmentId: eng.id },
    { name: "Senior Designer", departmentId: eng.id },
    { name: "Team Leader", departmentId: eng.id },
    { name: "Project Manager", departmentId: eng.id },
    { name: "Tester", departmentId: eng.id },
    { name: "SEO", departmentId: eng.id },
    { name: "HR Manager", departmentId: hrDept.id },
    { name: "HR Executive", departmentId: hrDept.id },
  ];

  for (const des of designations) {
    await prisma.designation.upsert({
      where: { name_departmentId: { name: des.name, departmentId: des.departmentId } },
      update: {},
      create: des,
    });
  }

  const se = await prisma.designation.findFirstOrThrow({
    where: { name: "Software Engineer", departmentId: eng.id },
  });
  const hrMgrDes = await prisma.designation.findFirstOrThrow({
    where: { name: "HR Manager", departmentId: hrDept.id },
  });

  await prisma.employee.upsert({
    where: { userId: adminUser.id },
    update: {},
    create: {
      employeeCode: "EMP-0001",
      userId: adminUser.id,
      firstName: "System",
      lastName: "Admin",
      email: "admin@hrms.local",
      mobile: "9000000001",
      joiningDate: new Date("2024-01-01"),
      departmentId: hrDept.id,
      designationId: hrMgrDes.id,
      employmentType: "FULL_TIME",
      employmentStatus: "ACTIVE",
      workLocation: "Head Office",
      gender: "MALE",
    },
  });

  const hrEmployee = await prisma.employee.upsert({
    where: { userId: hrUser.id },
    update: {},
    create: {
      employeeCode: "EMP-0002",
      userId: hrUser.id,
      firstName: "Priya",
      lastName: "Sharma",
      email: "sanjeevkambojekrocx@gmail.com",
      mobile: "9000000002",
      joiningDate: new Date("2024-02-01"),
      departmentId: hrDept.id,
      designationId: hrMgrDes.id,
      employmentType: "FULL_TIME",
      employmentStatus: "ACTIVE",
      workLocation: "Head Office",
      gender: "FEMALE",
      dateOfBirth: new Date("1992-05-15"),
    },
  });

  const employee = await prisma.employee.upsert({
    where: { userId: empUser.id },
    update: {},
    create: {
      employeeCode: "EMP-0003",
      userId: empUser.id,
      firstName: "Rahul",
      lastName: "Verma",
      email: "employee@hrms.local",
      mobile: "9000000003",
      joiningDate: new Date("2024-03-15"),
      departmentId: eng.id,
      designationId: se.id,
      reportingManagerId: hrEmployee.id,
      employmentType: "FULL_TIME",
      employmentStatus: "ACTIVE",
      workLocation: "Head Office",
      gender: "MALE",
      dateOfBirth: new Date("1995-08-20"),
    },
  });

  const leaveTypes = [
    { name: "Casual Leave", code: "CL", annualAllocation: 12, isPaid: true, carryForward: false },
    { name: "Medical Leave", code: "ML", annualAllocation: 4, isPaid: true, carryForward: false },
    { name: "Sandwich Leave", code: "SWL", annualAllocation: 4, isPaid: true, carryForward: false },
    { name: "Sick Leave", code: "SK", annualAllocation: 10, isPaid: true, carryForward: false },
    { name: "Earned Leave", code: "EL", annualAllocation: 15, isPaid: true, carryForward: true, maxCarryForward: 5 },
    { name: "Unpaid Leave", code: "UL", annualAllocation: 0, isPaid: false, carryForward: false },
    { name: "Compensatory Leave", code: "COFF", annualAllocation: 0, isPaid: true, carryForward: false },
  ];

  for (const lt of leaveTypes) {
    await prisma.leaveType.upsert({
      where: { code: lt.code },
      update: lt,
      create: lt,
    });
  }

  const year = new Date().getFullYear();
  const allLeaveTypes = await prisma.leaveType.findMany();
  for (const emp of [hrEmployee, employee]) {
    for (const lt of allLeaveTypes) {
      await prisma.leaveBalance.upsert({
        where: {
          employeeId_leaveTypeId_year: {
            employeeId: emp.id,
            leaveTypeId: lt.id,
            year,
          },
        },
        update: {},
        create: {
          employeeId: emp.id,
          leaveTypeId: lt.id,
          year,
          allocated: lt.annualAllocation,
          used: 0,
          pending: 0,
          carriedForward: 0,
        },
      });
    }
  }

  const technologies = [
    "React.js",
    "Next.js",
    "Node.js",
    "PHP",
    "Laravel",
    "WordPress",
    "Shopify",
    "Magento",
    "Python",
    "Java",
    ".NET",
    "React Native",
    "Flutter",
    "UI/UX Design",
    "QA / Testing",
    "DevOps",
    "Other",
  ];

  for (const name of technologies) {
    await prisma.technology.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }

  const docCategories = [
    "Company policies",
    "HR policies",
    "Employee handbook",
    "Holiday calendar",
    "Offer letter templates",
    "NDA agreements",
    "Company registration documents",
    "HR forms",
    "Employee guidelines",
    "Other important documents",
  ];

  for (const name of docCategories) {
    await prisma.documentCategory.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }

  const settings: Array<{ key: string; value: unknown }> = [
    { key: "company_name", value: "Ekrocx Technologies" },
    { key: "company_logo", value: "" },
    { key: "company_address", value: "Ahmedabad, Gujarat, India" },
    { key: "company_email", value: "hr@ekrocx.com" },
    { key: "company_phone", value: "+91 90000 00000" },
    { key: "office_start_time", value: "09:30" },
    { key: "office_end_time", value: "18:30" },
    { key: "late_after_minutes", value: 15 },
    { key: "early_departure_minutes", value: 15 },
    { key: "weekly_working_days", value: [1, 2, 3, 4, 5, 6] },
    { key: "saturday_off_policy", value: "ALTERNATE_2_4" },
    { key: "employee_id_prefix", value: "EMP" },
  ];

  for (const s of settings) {
    await prisma.companySetting.upsert({
      where: { key: s.key },
      update: { value: s.value as object },
      create: { key: s.key, value: s.value as object },
    });
  }

  const holidays = [
    { name: "Republic Day", date: new Date(`${year}-01-26`) },
    { name: "Independence Day", date: new Date(`${year}-08-15`) },
    { name: "Gandhi Jayanti", date: new Date(`${year}-10-02`) },
    { name: "Diwali", date: new Date(`${year}-11-08`) },
  ];

  for (const h of holidays) {
    await prisma.holiday.upsert({
      where: { date: h.date },
      update: { name: h.name },
      create: h,
    });
  }

  // Sample attendance for current month (employee)
  const today = new Date();
  for (let d = 1; d <= Math.min(today.getDate(), 10); d++) {
    const date = new Date(today.getFullYear(), today.getMonth(), d);
    if (date.getDay() === 0 || date.getDay() === 6) continue;
    const checkIn = new Date(date);
    checkIn.setHours(9, 25 + (d % 3) * 10, 0, 0);
    const checkOut = new Date(date);
    checkOut.setHours(18, 30, 0, 0);
    const totalHours = Number(((checkOut.getTime() - checkIn.getTime()) / 3600000).toFixed(2));

    await prisma.attendance.upsert({
      where: {
        employeeId_date: {
          employeeId: employee.id,
          date,
        },
      },
      update: {},
      create: {
        employeeId: employee.id,
        date,
        checkIn,
        checkOut,
        totalHours,
        status: checkIn.getHours() > 9 || (checkIn.getHours() === 9 && checkIn.getMinutes() > 45) ? "LATE" : "PRESENT",
        isLate: checkIn.getMinutes() > 45 && checkIn.getHours() === 9,
      },
    });
  }

  const reactTech = await prisma.technology.findUniqueOrThrow({ where: { name: "React.js" } });
  const candidate = await prisma.candidate.upsert({
    where: { candidateCode: "CAND-0001" },
    update: {},
    create: {
      candidateCode: "CAND-0001",
      fullName: "Amit Patel",
      email: "amit.patel@example.com",
      phone: "9876543210",
      additionalSkills: "TypeScript, Redux, Tailwind",
      totalExperience: 3.5,
      relevantExperience: 3,
      currentCompany: "TechSoft Pvt Ltd",
      currentDesignation: "Frontend Developer",
      currentSalary: 600000,
      expectedSalary: 800000,
      noticePeriodDays: 30,
      currentLocation: "Ahmedabad",
      preferredLocation: "Ahmedabad / Remote",
      applicationSource: "LinkedIn",
      status: "SCREENING",
      hrRemarks: "Strong React portfolio",
      technologies: {
        create: [{ technologyId: reactTech.id }],
      },
    },
  });

  await prisma.companyAnnouncement.createMany({
    data: [
      {
        title: "Welcome to HRMS",
        content: "Please update your profile and complete your document uploads.",
        authorId: adminUser.id,
        isActive: true,
      },
      {
        title: "Office Timing Reminder",
        content: "Working hours are 9:30 AM to 6:30 PM, Monday to Friday.",
        authorId: hrUser.id,
        isActive: true,
      },
    ],
    skipDuplicates: true,
  });

  // Document generator templates + letterhead (idempotent)
  const { ensureDocumentSeeds } = await import("../src/lib/document-generator");
  await ensureDocumentSeeds();

  console.log("Seed completed.");
  console.log("----------------------------------------");
  console.log("One-time setup accounts (change password on first login):");
  console.log("  Super Admin : admin@hrms.local / ChangeMe@123");
  console.log("  HR Manager  : sanjeevkambojekrocx@gmail.com / ChangeMe@123");
  console.log("  Employee    : employee@hrms.local / ChangeMe@123");
  console.log("----------------------------------------");
  console.log(`Sample candidate: ${candidate.fullName}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
