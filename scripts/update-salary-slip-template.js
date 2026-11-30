const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const content = `<p><strong>Payslip table layout</strong> — employee details, earnings, and deductions are filled automatically from payroll in table format (as per company payslip). Select employee and payroll period, then Preview / Save / Download PDF.</p>
<p>Worked days: {{present_days}} | LWP: {{unpaid_leaves}} | Gross: {{gross_salary}} | Net: {{net_salary}}</p>`;

async function main() {
  const tpl = await prisma.documentTemplate.findUnique({ where: { code: "SALARY_SLIP" } });
  if (!tpl) {
    console.log("SALARY_SLIP template missing");
    return;
  }
  const version = tpl.version + 1;
  await prisma.documentTemplate.update({
    where: { id: tpl.id },
    data: { content, version, name: "Salary Slip / Payslip" },
  });
  await prisma.documentTemplateVersion.create({
    data: {
      templateId: tpl.id,
      version,
      content,
      changeNote: "Table-format payslip layout matching company sample",
    },
  });
  console.log("Updated SALARY_SLIP to v" + version);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
