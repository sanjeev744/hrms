import { z } from "zod";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canGenerateDocuments } from "@/lib/permissions";
import {
  applyPlaceholders,
  buildEmployeeDocumentVars,
  buildPayrollDocumentVars,
  buildPayslipHtml,
  buildPayslipTableModel,
  ensureDocumentSeeds,
  getDefaultLetterhead,
} from "@/lib/document-generator";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  employeeId: z.number(),
  templateId: z.number().optional(),
  documentType: z.string().optional(),
  content: z.string().optional(),
  title: z.string().optional(),
  extras: z.record(z.string(), z.string()).optional(),
  payrollId: z.number().optional().nullable(),
  salaryMonth: z.number().optional().nullable(),
  salaryYear: z.number().optional().nullable(),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canGenerateDocuments(user)) return jsonError("Forbidden", 403);
    await ensureDocumentSeeds();

    const body = schema.parse(await request.json());
    const template = body.templateId
      ? await prisma.documentTemplate.findUnique({ where: { id: body.templateId } })
      : body.documentType
        ? await prisma.documentTemplate.findUnique({ where: { code: body.documentType } })
        : null;

    if (!template && !body.content) return jsonError("Template or content is required", 400);

    let extras = { ...(body.extras || {}) };
    let payrollId: number | null = body.payrollId || null;
    let payslipHtml: string | null = null;
    let payslipModel = null;

    if (template?.code === "SALARY_SLIP" || body.documentType === "SALARY_SLIP") {
      const payrollVars = await buildPayrollDocumentVars(
        body.employeeId,
        body.payrollId || undefined,
        body.salaryYear || undefined,
        body.salaryMonth || undefined
      );
      if (!payrollVars) {
        return jsonError("No payroll record found for this employee / period.", 400);
      }
      extras = { ...extras, ...payrollVars.vars };
      payrollId = payrollVars.payrollId;
      payslipModel = await buildPayslipTableModel(body.employeeId, payrollVars.payrollId);
      const letterheadForSlip = await getDefaultLetterhead();
      payslipHtml = buildPayslipHtml(payslipModel, {
        logoUrl: "/letterhead/logo.png",
        footerText:
          letterheadForSlip.footerText ||
          [
            letterheadForSlip.addressLine1,
            letterheadForSlip.phone
              ? /^phone\s*no\s*:/i.test(String(letterheadForSlip.phone).trim())
                ? String(letterheadForSlip.phone).trim()
                : `Phone No : ${String(letterheadForSlip.phone).trim()}`
              : "",
            letterheadForSlip.email ? `E-MAIL : ${letterheadForSlip.email}` : "",
          ]
            .filter(Boolean)
            .join("  "),
        website: letterheadForSlip.website,
      });
    }

    const vars = await buildEmployeeDocumentVars(body.employeeId, extras);
    const rawContent = body.content || template!.content;
    const filled = payslipHtml || applyPlaceholders(rawContent, vars);
    const letterhead = await getDefaultLetterhead();

    return jsonOk({
      title: body.title || template?.name || "Employee Document",
      content: filled,
      variables: vars,
      template,
      letterhead,
      payrollId,
      isPayslip: Boolean(payslipHtml),
      payslipHtml,
      payslipModel,
    });
  });
}
