import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canGenerateDocuments } from "@/lib/permissions";
import {
  applyPlaceholders,
  buildEmployeeDocumentVars,
  buildPayrollDocumentVars,
  buildPayslipHtml,
  buildPayslipTableModel,
  ensureDocumentSeeds,
  generateDocumentPdf,
  generatePayslipPdf,
  getDefaultLetterhead,
  nextDocumentCode,
} from "@/lib/document-generator";
import { parseDateInput } from "@/lib/utils";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") || "").trim();
    const employeeId = searchParams.get("employeeId");
    const documentType = searchParams.get("documentType");
    const status = searchParams.get("status");
    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const pageSize = Math.min(50, Math.max(1, Number(searchParams.get("pageSize") || 20)));

    if (user.role === "EMPLOYEE") {
      if (!user.employeeId) return jsonOk({ items: [], total: 0, page, pageSize });
      const where: Prisma.GeneratedDocumentWhereInput = {
        employeeId: user.employeeId,
        sharedWithEmployee: true,
        ...(documentType ? { documentType } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q } },
                { documentCode: { contains: q } },
                { documentType: { contains: q } },
              ],
            }
          : {}),
      };
      const [total, items] = await Promise.all([
        prisma.generatedDocument.count({ where }),
        prisma.generatedDocument.findMany({
          where,
          include: {
            employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true } },
            generatedBy: { select: { email: true } },
          },
          orderBy: { id: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      return jsonOk({ items, total, page, pageSize });
    }

    if (!canGenerateDocuments(user)) return jsonError("Forbidden", 403);

    const where: Prisma.GeneratedDocumentWhereInput = {
      ...(employeeId ? { employeeId: Number(employeeId) } : {}),
      ...(documentType ? { documentType } : {}),
      ...(status ? { status: status as Prisma.EnumGeneratedDocumentStatusFilter["equals"] } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q } },
              { documentCode: { contains: q } },
              { documentType: { contains: q } },
              { employee: { firstName: { contains: q } } },
              { employee: { lastName: { contains: q } } },
              { employee: { employeeCode: { contains: q } } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.generatedDocument.count({ where }),
      prisma.generatedDocument.findMany({
        where,
        include: {
          employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true } },
          generatedBy: { select: { email: true } },
          template: { select: { id: true, name: true, code: true } },
        },
        orderBy: { id: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return jsonOk({ items, total, page, pageSize });
  });
}

const saveSchema = z.object({
  employeeId: z.number(),
  templateId: z.number().optional().nullable(),
  documentType: z.string().min(1),
  title: z.string().min(1),
  content: z.string().min(1),
  issueDate: z.string().optional(),
  status: z.enum(["DRAFT", "FINAL", "SHARED"]).default("FINAL"),
  sharedWithEmployee: z.boolean().optional(),
  extras: z.record(z.string(), z.string()).optional(),
  payrollId: z.number().optional().nullable(),
  salaryMonth: z.number().optional().nullable(),
  salaryYear: z.number().optional().nullable(),
  regeneratePdf: z.boolean().optional(),
  includeSignature: z.boolean().optional(),
  includeStamp: z.boolean().optional(),
  includeWatermark: z.boolean().optional(),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canGenerateDocuments(user)) return jsonError("Forbidden", 403);
    await ensureDocumentSeeds();

    const body = saveSchema.parse(await request.json());
    const employee = await prisma.employee.findUnique({ where: { id: body.employeeId } });
    if (!employee || employee.deletedAt) return jsonError("Employee not found", 404);

    const template = body.templateId
      ? await prisma.documentTemplate.findUnique({ where: { id: body.templateId } })
      : await prisma.documentTemplate.findUnique({ where: { code: body.documentType } });

    let extras = { ...(body.extras || {}) };
    let payrollId = body.payrollId || null;

    if (body.documentType === "SALARY_SLIP" || template?.code === "SALARY_SLIP") {
      const payrollVars = await buildPayrollDocumentVars(
        body.employeeId,
        body.payrollId || undefined,
        body.salaryYear || undefined,
        body.salaryMonth || undefined
      );
      if (!payrollVars) return jsonError("No payroll record found for salary slip.", 400);
      extras = { ...extras, ...payrollVars.vars };
      payrollId = payrollVars.payrollId;
    }

    const vars = await buildEmployeeDocumentVars(body.employeeId, extras);
    let filledContent = applyPlaceholders(body.content, vars);
    const documentCode = await nextDocumentCode();
    const issueDate = body.issueDate ? parseDateInput(body.issueDate) : new Date();

    let pdf: { buffer: Buffer; relativePath: string; fileName: string };
    if ((body.documentType === "SALARY_SLIP" || template?.code === "SALARY_SLIP") && payrollId) {
      const payslipModel = await buildPayslipTableModel(body.employeeId, payrollId);
      const letterheadForSlip = await getDefaultLetterhead();
      filledContent = buildPayslipHtml(payslipModel, {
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
      pdf = await generatePayslipPdf({
        employeeId: body.employeeId,
        payrollId,
        documentCode,
      });
    } else {
      const includeSignature = body.includeSignature !== false;
      const includeStamp = body.includeStamp === true;
      const includeWatermark = body.includeWatermark !== false;
      try {
        pdf = await generateDocumentPdf({
          title: body.title,
          body: filledContent,
          documentCode,
          includeSignature,
          includeStamp: includeSignature && includeStamp,
          includeWatermark,
          signatoryName: extras.authorized_signatory || extras.hr_name || "Authorized Signatory",
        });
      } catch (err) {
        console.error("generateDocumentPdf failed", err);
        return jsonError(
          err instanceof Error ? `PDF generation failed: ${err.message}` : "PDF generation failed",
          500
        );
      }
    }

    const shared =
      body.sharedWithEmployee ?? (body.status === "SHARED" || body.status === "FINAL");

    const includeSignatureSaved = body.includeSignature !== false;
    const includeStampSaved = body.includeStamp === true;
    const includeWatermarkSaved = body.includeWatermark !== false;
    const variablesPayload = {
      ...vars,
      __signature: {
        includeSignature: includeSignatureSaved,
        includeStamp: includeSignatureSaved && includeStampSaved,
        includeWatermark: includeWatermarkSaved,
        signatoryName: extras.authorized_signatory || extras.hr_name || "Authorized Signatory",
      },
    };

    const created = await prisma.generatedDocument.create({
      data: {
        documentCode,
        employeeId: body.employeeId,
        templateId: template?.id,
        documentType: body.documentType,
        title: body.title,
        issueDate,
        content: filledContent,
        variables: variablesPayload,
        templateVersion: template?.version || 1,
        status: body.status,
        sharedWithEmployee: shared,
        pdfFileName: pdf.fileName,
        pdfFilePath: pdf.relativePath,
        payrollId,
        generatedById: user.id,
      },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true } },
      },
    });

    await prisma.documentApprovalHistory.create({
      data: {
        documentId: created.id,
        action: "GENERATED",
        remarks: `Generated ${body.documentType}`,
        actedById: user.id,
      },
    });

    return jsonOk(created, 201);
  });
}
