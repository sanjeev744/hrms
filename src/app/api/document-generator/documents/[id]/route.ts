import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import {
  canGenerateDocuments,
  canViewGeneratedDocument,
} from "@/lib/permissions";
import {
  applyPlaceholders,
  buildEmployeeDocumentVars,
  generateDocumentPdf,
  generatePayslipPdf,
} from "@/lib/document-generator";
import { parseDateInput } from "@/lib/utils";

type Ctx = { params: { id: string } };

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = Number(ctx.params.id);
    const item = await prisma.generatedDocument.findUnique({
      where: { id },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            department: true,
            designation: true,
          },
        },
        template: true,
        generatedBy: { select: { email: true } },
        approvals: {
          orderBy: { id: "desc" },
          include: { actedBy: { select: { email: true } } },
        },
      },
    });
    if (!item) return jsonError("Document not found", 404);
    if (!canViewGeneratedDocument(user, item.employeeId, item.sharedWithEmployee)) {
      return jsonError("Forbidden", 403);
    }
    return jsonOk(item);
  });
}

const updateSchema = z.object({
  title: z.string().min(1).optional(),
  content: z.string().min(1).optional(),
  issueDate: z.string().optional(),
  status: z.enum(["DRAFT", "FINAL", "SHARED", "ARCHIVED"]).optional(),
  sharedWithEmployee: z.boolean().optional(),
  extras: z.record(z.string(), z.string()).optional(),
  regeneratePdf: z.boolean().optional(),
});

export async function PUT(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canGenerateDocuments(user)) return jsonError("Forbidden", 403);
    const id = Number(ctx.params.id);
    const body = updateSchema.parse(await request.json());
    const existing = await prisma.generatedDocument.findUnique({ where: { id } });
    if (!existing) return jsonError("Document not found", 404);

    let content = body.content ?? existing.content;
    let variables = (existing.variables as Record<string, string>) || {};

    if (body.content || body.extras) {
      const vars = await buildEmployeeDocumentVars(existing.employeeId, {
        ...variables,
        ...(body.extras || {}),
      });
      variables = vars;
      content = applyPlaceholders(body.content || existing.content, vars);
    }

    let pdfFileName = existing.pdfFileName;
    let pdfFilePath = existing.pdfFilePath;

    if (body.regeneratePdf !== false) {
      if (existing.documentType === "SALARY_SLIP" && existing.payrollId) {
        const pdf = await generatePayslipPdf({
          employeeId: existing.employeeId,
          payrollId: existing.payrollId,
          documentCode: existing.documentCode,
        });
        pdfFileName = pdf.fileName;
        pdfFilePath = pdf.relativePath;
      } else {
        const pdf = await generateDocumentPdf({
          title: body.title || existing.title,
          body: content,
          documentCode: existing.documentCode,
        });
        pdfFileName = pdf.fileName;
        pdfFilePath = pdf.relativePath;
      }
    }

    const updated = await prisma.generatedDocument.update({
      where: { id },
      data: {
        title: body.title ?? existing.title,
        content,
        variables,
        issueDate: body.issueDate ? parseDateInput(body.issueDate) : existing.issueDate,
        status: body.status ?? existing.status,
        sharedWithEmployee: body.sharedWithEmployee ?? existing.sharedWithEmployee,
        pdfFileName,
        pdfFilePath,
      },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true } },
      },
    });

    await prisma.documentApprovalHistory.create({
      data: {
        documentId: id,
        action: "UPDATED",
        remarks: body.status ? `Status: ${body.status}` : "Document updated",
        actedById: user.id,
      },
    });

    return jsonOk(updated);
  });
}
