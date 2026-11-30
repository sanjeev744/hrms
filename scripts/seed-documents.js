const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

const DEFAULT_TEMPLATE_BODIES = {
  EXPERIENCE_CERTIFICATE: {
    name: "Employee Experience Certificate",
    category: "CERTIFICATE",
    content: `To Whom It May Concern

This is to certify that {{gender_title}} {{employee_name}} has been employed with {{company_name}} as a {{designation}} from {{joining_date}} to {{relieving_date}}.

During {{possessive}} tenure with our organization, {{subject_pronoun}} was responsible for assigned duties and consistently demonstrated sincerity, professionalism, and dedication toward work.

We found {{pronoun}} to be hardworking, honest, and reliable. {{possessive}} contribution to the organization was valuable, and we appreciate the efforts put in during the period of employment.

We wish {{pronoun}} all the best for future endeavors.

Authorized Signatory`,
  },
  JOINING_LETTER: {
    name: "Joining Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

We are pleased to welcome you to {{company_name}} as {{designation}} in the {{department}} department, effective from {{joining_date}}.

Your Employee ID is {{employee_id}}. Please report to your reporting manager and complete joining formalities with the HR department.

We look forward to a successful association.

Authorized Signatory
{{company_name}}`,
  },
  APPOINTMENT_LETTER: {
    name: "Appointment Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

We are pleased to appoint you as {{designation}} in {{department}} at {{company_name}} with effect from {{joining_date}}.

Your gross monthly salary will be {{monthly_salary}} (Annual CTC: {{annual_salary}}), subject to statutory deductions as applicable.

Please sign and return a copy of this letter as acceptance of the terms of employment.

Authorized Signatory
{{company_name}}`,
  },
  OFFER_LETTER: {
    name: "Offer Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

We are delighted to offer you the position of {{designation}} in the {{department}} department at {{company_name}}.

Proposed joining date: {{joining_date}}
Proposed monthly gross salary: {{monthly_salary}}

Please confirm your acceptance of this offer by signing and returning this letter.

Authorized Signatory
{{company_name}}`,
  },
  RELIEVING_LETTER: {
    name: "Relieving Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

To Whom It May Concern

This is to certify that {{gender_title}} {{employee_name}} (Employee ID: {{employee_id}}), who was working with {{company_name}} as {{designation}}, has been relieved from {{possessive}} duties with effect from {{relieving_date}}.

{{subject_pronoun}} joined our organization on {{joining_date}} and has completed all exit formalities.

We wish {{pronoun}} success in {{possessive}} future endeavors.

Authorized Signatory
{{company_name}}`,
  },
  EMPLOYMENT_VERIFICATION: {
    name: "Employment Verification Certificate",
    category: "CERTIFICATE",
    content: `Date: {{document_date}}

To Whom It May Concern

This is to verify that {{gender_title}} {{employee_name}} (Employee ID: {{employee_id}}) is/was employed with {{company_name}} as {{designation}} in {{department}}.

Employment period: {{joining_date}} to {{relieving_date}}

This certificate is issued upon request for official purposes.

Authorized Signatory
{{company_name}}`,
  },
  SALARY_CERTIFICATE: {
    name: "Salary Certificate",
    category: "CERTIFICATE",
    content: `Date: {{document_date}}

To Whom It May Concern

This is to certify that {{gender_title}} {{employee_name}} (Employee ID: {{employee_id}}) is employed with {{company_name}} as {{designation}} in {{department}}.

{{possessive}} current monthly gross salary is {{monthly_salary}} (Basic: {{basic_salary}}).

This certificate is issued for official purposes.

Authorized Signatory
{{company_name}}`,
  },
  INCREMENT_LETTER: {
    name: "Increment Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

We are pleased to inform you that your salary has been revised. Your revised monthly gross salary is {{monthly_salary}}, effective from {{document_date}}.

We appreciate your contribution as {{designation}} and look forward to your continued performance.

Authorized Signatory
{{company_name}}`,
  },
  PROMOTION_LETTER: {
    name: "Promotion Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

We are pleased to promote you to the position of {{designation}} in {{department}}, effective from {{document_date}}.

Your revised monthly gross salary will be {{monthly_salary}}.

Congratulations on your promotion.

Authorized Signatory
{{company_name}}`,
  },
  WARNING_LETTER: {
    name: "Warning Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

This letter serves as a formal warning regarding the conduct/performance concern raised against you.

You are advised to improve immediately and adhere to company policies. Further instances may lead to disciplinary action as per company rules.

Employee ID: {{employee_id}}
Designation: {{designation}}

Authorized Signatory
{{company_name}}`,
  },
  INTERNSHIP_CERTIFICATE: {
    name: "Internship Certificate",
    category: "CERTIFICATE",
    content: `Date: {{document_date}}

To Whom It May Concern

This is to certify that {{gender_title}} {{employee_name}} has successfully completed an internship with {{company_name}} as {{designation}} from {{joining_date}} to {{relieving_date}}.

During the internship, {{subject_pronoun}} demonstrated sincerity and willingness to learn.

We wish {{pronoun}} success ahead.

Authorized Signatory
{{company_name}}`,
  },
  NOC: {
    name: "No Objection Certificate (NOC)",
    category: "CERTIFICATE",
    content: `Date: {{document_date}}

To Whom It May Concern

This is to certify that {{company_name}} has no objection to {{gender_title}} {{employee_name}} (Employee ID: {{employee_id}}), working as {{designation}}, for the purpose stated by the employee.

This NOC is issued on {{document_date}} upon request.

Authorized Signatory
{{company_name}}`,
  },
  FULL_AND_FINAL: {
    name: "Full and Final Settlement Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

This letter confirms completion of your Full and Final settlement with {{company_name}}.

Employee ID: {{employee_id}}
Designation: {{designation}}
Date of Joining: {{joining_date}}
Date of Relieving: {{relieving_date}}

All dues, subject to applicable deductions, have been processed as per company policy.

Authorized Signatory
{{company_name}}`,
  },
  CUSTOM: {
    name: "Other Custom Document",
    category: "CUSTOM",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

[Enter custom content here]

Employee ID: {{employee_id}}
Designation: {{designation}}
Department: {{department}}

Authorized Signatory
{{company_name}}`,
  },
  SALARY_SLIP: {
    name: "Salary Slip / Payslip",
    category: "PAYSLIP",
    content: `SALARY SLIP — {{salary_month}}/{{salary_year}}

Employee: {{employee_name}} ({{employee_id}})
Department: {{department}}
Designation: {{designation}}

Basic: {{basic_salary}}
Allowances: {{allowances}}
Gross: {{gross_salary}}
Present Days: {{present_days}}
Unpaid Leaves: {{unpaid_leaves}}
Half Days: {{half_days}}
Attendance Deductions: {{attendance_deductions}}
Other Deductions: {{other_deductions}}
Bonuses: {{bonuses}}
Net Payable: {{net_salary}}

Payment Status: {{payment_status}}`,
  },
};

async function main() {
  console.log("Seeding document generator templates...");

  const variables = [
    { key: "employee_name", label: "Employee Name", source: "EMPLOYEE" },
    { key: "employee_id", label: "Employee ID", source: "EMPLOYEE" },
    { key: "designation", label: "Designation", source: "EMPLOYEE" },
    { key: "department", label: "Department", source: "EMPLOYEE" },
    { key: "joining_date", label: "Joining Date", source: "EMPLOYEE" },
    { key: "relieving_date", label: "Relieving Date", source: "MANUAL" },
    { key: "document_date", label: "Document Date", source: "SYSTEM" },
    { key: "monthly_salary", label: "Monthly Salary", source: "SALARY" },
    { key: "annual_salary", label: "Annual Salary", source: "SALARY" },
    { key: "company_name", label: "Company Name", source: "COMPANY" },
    { key: "company_address", label: "Company Address", source: "COMPANY" },
    { key: "hr_name", label: "HR Name", source: "MANUAL" },
    { key: "authorized_signatory", label: "Authorized Signatory", source: "MANUAL" },
  ];

  for (const v of variables) {
    await prisma.documentVariable.upsert({
      where: { key: v.key },
      update: { label: v.label, source: v.source },
      create: v,
    });
  }

  const existingLh = await prisma.companyLetterhead.findFirst({ where: { isDefault: true } });
  if (!existingLh) {
    await prisma.companyLetterhead.create({
      data: {
        name: "Default Letterhead",
        isDefault: true,
        logoPath: "letterhead/logo.jpeg",
        companyName: "Ekrocx Technologies",
        addressLine1:
          "Plot No E-288 3rd Floor Indl. Area Phase-A, Sahibzada Ajit Singh Nagar, Punjab 160055",
        phone: "077430 27656",
        email: "sanjeevkambojekrocx@gmail.com",
        footerText:
          "Plot No E-288 3rd Floor Indl. Area Phase-A, Sahibzada Ajit Singh Nagar, Punjab 160055  077430 27656, E-MAIL : sanjeevkambojekrocx@gmail.com",
        confidentialityNote: "This document is confidential and intended for the addressee only.",
        primaryColor: "#0f766e",
      },
    });
  }

  for (const [code, tpl] of Object.entries(DEFAULT_TEMPLATE_BODIES)) {
    const existing = await prisma.documentTemplate.findUnique({ where: { code } });
    if (existing) {
      console.log(`  skip ${code}`);
      continue;
    }
    const created = await prisma.documentTemplate.create({
      data: {
        code,
        name: tpl.name,
        category: tpl.category,
        content: tpl.content,
        isSystem: true,
        isActive: true,
        version: 1,
      },
    });
    await prisma.documentTemplateVersion.create({
      data: {
        templateId: created.id,
        version: 1,
        content: tpl.content,
        changeNote: "Initial system template",
      },
    });
    console.log(`  created ${code}`);
  }

  console.log("Document generator seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
