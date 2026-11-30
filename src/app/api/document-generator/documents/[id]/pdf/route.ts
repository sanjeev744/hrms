import { readFile } from "fs/promises";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonError } from "@/lib/api";
import { canViewGeneratedDocument, canGenerateDocuments } from "@/lib/permissions";
import { resolveUploadPath } from "@/lib/files";
import {
  generateDocumentPdf,
  generatePayslipPdf,
} from "@/lib/document-generator";

type Ctx = { params: { id: string } };

export async function GET(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = Number(ctx.params.id);
    const download = new URL(request.url).searchParams.get("download") === "1";
    const regenerate = new URL(request.url).searchParams.get("regenerate") === "1";

    const item = await prisma.generatedDocument.findUnique({ where: { id } });
    if (!item) return jsonError("Document not found", 404);
    if (!canViewGeneratedDocument(user, item.employeeId, item.sharedWithEmployee)) {
      return jsonError("Forbidden", 403);
    }

    let filePath = item.pdfFilePath;
    let fileName = item.pdfFileName || `${item.documentCode}.pdf`;
    let buffer: Buffer;

    if (regenerate && canGenerateDocuments(user)) {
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
        const sig =
          item.variables &&
          typeof item.variables === "object" &&
          !Array.isArray(item.variables) &&
          (item.variables as Record<string, unknown>).__signature &&
          typeof (item.variables as Record<string, unknown>).__signature === "object"
            ? ((item.variables as Record<string, unknown>).__signature as Record<string, unknown>)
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
            typeof sig.signatoryName === "string"
              ? sig.signatoryName
              : "Authorized Signatory",
        });
        buffer = pdf.buffer;
        filePath = pdf.relativePath;
        fileName = pdf.fileName;
      }
      await prisma.generatedDocument.update({
        where: { id },
        data: { pdfFileName: fileName, pdfFilePath: filePath },
      });
    } else if (filePath) {
      try {
        buffer = await readFile(resolveUploadPath(filePath));
      } catch {
        if (item.documentType === "SALARY_SLIP" && item.payrollId) {
          const pdf = await generatePayslipPdf({
            employeeId: item.employeeId,
            payrollId: item.payrollId,
            documentCode: item.documentCode,
          });
          buffer = pdf.buffer;
          fileName = pdf.fileName;
          await prisma.generatedDocument.update({
            where: { id },
            data: { pdfFileName: pdf.fileName, pdfFilePath: pdf.relativePath },
          });
        } else {
          const sig =
            item.variables &&
            typeof item.variables === "object" &&
            !Array.isArray(item.variables) &&
            (item.variables as Record<string, unknown>).__signature &&
            typeof (item.variables as Record<string, unknown>).__signature === "object"
              ? ((item.variables as Record<string, unknown>).__signature as Record<string, unknown>)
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
              typeof sig.signatoryName === "string"
                ? sig.signatoryName
                : "Authorized Signatory",
          });
          buffer = pdf.buffer;
          fileName = pdf.fileName;
          await prisma.generatedDocument.update({
            where: { id },
            data: { pdfFileName: pdf.fileName, pdfFilePath: pdf.relativePath },
          });
        }
      }
    } else {
      return jsonError("PDF not available", 404);
    }

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
      },
    });
  });
}
