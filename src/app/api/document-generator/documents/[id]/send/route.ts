import { readFile } from "fs/promises";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { canGenerateDocuments } from "@/lib/permissions";
import { resolveUploadPath } from "@/lib/files";
import {
  generateDocumentPdf,
  generatePayslipPdf,
} from "@/lib/document-generator";
import { buildDocumentEmailBody, sendMail } from "@/lib/mail";
import { createAuditLog } from "@/lib/audit";
import { fullName } from "@/lib/utils";

type Ctx = { params: { id: string } };

const bodySchema = z.object({
  to: z.string().email().optional(),
  message: z.string().max(2000).optional(),
});

async function getDocumentPdfBuffer(item: {
  id: number;
  employeeId: number;
  documentType: string;
  documentCode: string;
  title: string;
  content: string;
  payrollId: number | null;
  pdfFilePath: string | null;
  pdfFileName: string | null;
  variables?: unknown;
}) {
  let filePath = item.pdfFilePath;
  let fileName = item.pdfFileName || `${item.documentCode}.pdf`;
  let buffer: Buffer;

  if (filePath) {
    try {
      buffer = await readFile(resolveUploadPath(filePath));
      return { buffer, fileName, filePath };
    } catch {
      // regenerate below
    }
  }

  if (item.documentType === "SALARY_SLIP" && item.payrollId) {
    const pdf = await generatePayslipPdf({
      employeeId: item.employeeId,
      payrollId: item.payrollId,
      documentCode: item.documentCode,
    });
    buffer = pdf.buffer;
    filePath = pdf.relativePath;
    fileName = pdf.fileName;
  } else {
    const vars =
      item &&
      "variables" in item &&
      item.variables &&
      typeof item.variables === "object" &&
      !Array.isArray(item.variables)
        ? (item.variables as Record<string, unknown>)
        : {};
    const sig =
      vars.__signature && typeof vars.__signature === "object"
        ? (vars.__signature as Record<string, unknown>)
        : {};
    const includeSignature = sig.includeSignature !== false;
    const pdf = await generateDocumentPdf({
      title: item.title,
      body: item.content,
      documentCode: item.documentCode,
      includeSignature,
      includeStamp: includeSignature && sig.includeStamp === true,
      includeWatermark: sig.includeWatermark !== false,
      signatoryName:
        typeof sig.signatoryName === "string" ? sig.signatoryName : "Authorized Signatory",
    });
    buffer = pdf.buffer;
    filePath = pdf.relativePath;
    fileName = pdf.fileName;
  }

  await prisma.generatedDocument.update({
    where: { id: item.id },
    data: {
      pdfFileName: fileName,
      pdfFilePath: filePath,
      sharedWithEmployee: true,
    },
  });

  return { buffer, fileName, filePath };
}

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canGenerateDocuments(user)) {
      return jsonError("Forbidden", 403);
    }

    const id = Number(ctx.params.id);
    if (!Number.isFinite(id)) return jsonError("Invalid document id", 400);

    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const item = await prisma.generatedDocument.findUnique({
      where: { id },
      include: {
        employee: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
          },
        },
      },
    });

    if (!item) return jsonError("Document not found", 404);

    const to = (parsed.data.to || item.employee.email || "").trim();
    if (!to) {
      return jsonError("Employee has no email address on file", 400);
    }

    const { buffer, fileName } = await getDocumentPdfBuffer(item);
    const employeeName = fullName(item.employee.firstName, item.employee.lastName);
    const emailBody = await buildDocumentEmailBody({
      employeeName,
      documentTitle: item.title,
      documentCode: item.documentCode,
    });

    const customNote = parsed.data.message?.trim();
    const html = customNote
      ? `${emailBody.html}<p style="margin-top:16px;white-space:pre-wrap">${customNote}</p>`
      : emailBody.html;
    const text = customNote ? `${emailBody.text}\n\n${customNote}` : emailBody.text;

    try {
      const result = await sendMail({
        to,
        subject: emailBody.subject,
        text,
        html,
        attachments: [
          {
            filename: fileName,
            content: buffer,
            contentType: "application/pdf",
          },
        ],
      });

      await prisma.generatedDocument.update({
        where: { id },
        data: { sharedWithEmployee: true },
      });

      await createAuditLog({
        userId: user.id,
        action: "SEND_DOCUMENT_EMAIL",
        entityType: "GeneratedDocument",
        entityId: String(id),
        details: {
          to,
          documentCode: item.documentCode,
          employeeId: item.employeeId,
          messageId: result.messageId,
        },
        ipAddress: getClientIp(request),
      });

      return jsonOk({
        ok: true,
        to,
        messageId: result.messageId,
        message: `Document emailed to ${to}`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to send email";
      return jsonError(message, 400);
    }
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
