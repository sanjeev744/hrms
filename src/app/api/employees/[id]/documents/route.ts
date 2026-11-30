import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canAccessEmployeeRecord, canManageEmployees } from "@/lib/permissions";
import { saveUpload } from "@/lib/files";
import { createAuditLog } from "@/lib/audit";

type Ctx =
  | { params: Promise<{ id: string }> }
  | { params: { id: string } };

async function resolveEmployeeId(ctx: Ctx) {
  const params = await Promise.resolve(ctx.params);
  return Number(params.id);
}

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const employeeId = await resolveEmployeeId(ctx);
    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) return jsonError("Employee not found", 404);
    if (!canAccessEmployeeRecord(user, employeeId, employee.userId)) {
      return jsonError("Forbidden", 403);
    }

    const items = await prisma.employeeDocument.findMany({
      where: {
        employeeId,
        deletedAt: null,
        ...(user.role === "EMPLOYEE" ? { employeeVisible: true } : {}),
      },
      orderBy: { createdAt: "desc" },
    });

    return jsonOk(items);
  });
}

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManageEmployees(user)) return jsonError("Forbidden", 403);
    const employeeId = await resolveEmployeeId(ctx);
    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) return jsonError("Employee not found", 404);

    const form = await request.formData();
    const category = String(form.get("category") || "Other");
    const title = String(form.get("title") || category);
    const isSensitive = String(form.get("isSensitive") || "false") === "true";
    const employeeVisible = String(form.get("employeeVisible") || "true") !== "false";
    const file = form.get("file");
    if (!(file instanceof File)) return jsonError("File is required", 400);

    const saved = await saveUpload(file, `employees/${employeeId}`);
    if (!saved.ok) return jsonError(saved.error, 400);

    // Unique ID/KYC categories keep one active file (versioned replace).
    // Education / experience / other can have multiple files.
    const uniqueCategories = new Set([
      "PAN Card",
      "Aadhaar Card",
      "Passport",
      "Driving License",
      "Photo",
      "Bank Details / Cancelled Cheque",
      "Address Proof",
    ]);
    const replaceExisting = uniqueCategories.has(category);

    const latest = replaceExisting
      ? await prisma.employeeDocument.findFirst({
          where: { employeeId, category, deletedAt: null },
          orderBy: { version: "desc" },
        })
      : null;

    const doc = await prisma.$transaction(async (tx) => {
      if (latest) {
        await tx.employeeDocument.update({
          where: { id: latest.id },
          data: { deletedAt: new Date() },
        });
      }

      return tx.employeeDocument.create({
        data: {
          employeeId,
          category,
          title,
          fileName: saved.fileName,
          filePath: saved.filePath,
          fileType: saved.fileType,
          fileSize: saved.fileSize,
          version: (latest?.version || 0) + 1,
          isSensitive,
          employeeVisible,
          uploadedById: user.id,
          replacedById: latest?.id,
        },
      });
    });

    await createAuditLog({
      userId: user.id,
      action: "UPLOAD_EMPLOYEE_DOCUMENT",
      entityType: "EmployeeDocument",
      entityId: String(doc.id),
    });

    return jsonOk(doc, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function DELETE(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManageEmployees(user)) return jsonError("Forbidden", 403);
    const employeeId = await resolveEmployeeId(ctx);
    const docId = Number(new URL(request.url).searchParams.get("docId"));
    if (!docId) return jsonError("docId required", 400);

    await prisma.employeeDocument.updateMany({
      where: { id: docId, employeeId },
      data: { deletedAt: new Date() },
    });

    return jsonOk({ deleted: true });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
