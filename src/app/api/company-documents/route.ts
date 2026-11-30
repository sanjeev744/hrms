import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { saveUpload } from "@/lib/files";
import { createAuditLog } from "@/lib/audit";
import { DocumentVisibility, Prisma } from "@prisma/client";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const categoryId = searchParams.get("categoryId");
    const includeArchived = searchParams.get("archived") === "true";

    let employeeDeptId: number | null = null;
    if (user.employeeId) {
      const emp = await prisma.employee.findUnique({
        where: { id: user.employeeId },
        select: { departmentId: true },
      });
      employeeDeptId = emp?.departmentId ?? null;
    }

    const isHrAdmin = user.role === "SUPER_ADMIN" || user.role === "HR_MANAGER";

    const where: Prisma.CompanyDocumentWhereInput = {
      deletedAt: null,
      ...(includeArchived && isHrAdmin ? {} : { isArchived: false }),
      ...(categoryId ? { categoryId: parseInt(categoryId, 10) } : {}),
    };

    if (!isHrAdmin) {
      where.OR = [
        { visibility: "ALL_EMPLOYEES" },
        ...(employeeDeptId
          ? [
              {
                visibility: "SELECTED_DEPARTMENTS" as DocumentVisibility,
                departments: { some: { departmentId: employeeDeptId } },
              },
            ]
          : []),
      ];
    }

    const docs = await prisma.companyDocument.findMany({
      where,
      include: {
        category: true,
        departments: { include: { department: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return jsonOk(docs);
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return jsonError("File is required", 400);

    const title = String(form.get("title") || file.name).trim();
    if (!title) return jsonError("Title is required", 400);

    const description = form.get("description") ? String(form.get("description")) : null;
    const categoryIdRaw = form.get("categoryId");
    const categoryId = categoryIdRaw ? parseInt(String(categoryIdRaw), 10) : null;
    const visibility = (String(form.get("visibility") || "ALL_EMPLOYEES") as DocumentVisibility);
    const deptRaw = form.get("departmentIds");
    let departmentIds: number[] = [];
    if (deptRaw) {
      try {
        const parsed = JSON.parse(String(deptRaw));
        if (Array.isArray(parsed)) departmentIds = parsed.map(Number).filter((n) => !Number.isNaN(n));
      } catch {
        departmentIds = String(deptRaw)
          .split(",")
          .map((s) => parseInt(s.trim(), 10))
          .filter((n) => !Number.isNaN(n));
      }
    }

    const saved = await saveUpload(file, "company-documents");
    if (!saved.ok) return jsonError(saved.error, 400);

    const doc = await prisma.companyDocument.create({
      data: {
        title,
        description,
        categoryId: categoryId && !Number.isNaN(categoryId) ? categoryId : null,
        fileName: saved.fileName,
        filePath: saved.filePath,
        fileType: saved.fileType,
        fileSize: saved.fileSize,
        visibility,
        uploadedById: user.id,
        departments:
          visibility === "SELECTED_DEPARTMENTS" && departmentIds.length
            ? { create: departmentIds.map((departmentId) => ({ departmentId })) }
            : undefined,
      },
      include: {
        category: true,
        departments: { include: { department: true } },
      },
    });

    await createAuditLog({
      userId: user.id,
      action: "UPLOAD_COMPANY_DOCUMENT",
      entityType: "CompanyDocument",
      entityId: String(doc.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(doc, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
