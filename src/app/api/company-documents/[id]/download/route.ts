import { createReadStream } from "fs";
import { stat } from "fs/promises";
import { Readable } from "stream";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonError } from "@/lib/api";
import { resolveUploadPath } from "@/lib/files";

type Ctx = { params: Promise<{ id: string }> } | { params: { id: string } };

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const doc = await prisma.companyDocument.findFirst({
      where: { id, deletedAt: null, isArchived: false },
      include: { departments: true },
    });
    if (!doc) return jsonError("Document not found", 404);

    const isHrAdmin = user.role === "SUPER_ADMIN" || user.role === "HR_MANAGER";

    if (!isHrAdmin) {
      if (doc.visibility === "HR_AND_ADMIN" || doc.visibility === "PRIVATE") {
        return jsonError("Forbidden", 403);
      }
      if (doc.visibility === "SELECTED_DEPARTMENTS") {
        if (!user.employeeId) return jsonError("Forbidden", 403);
        const emp = await prisma.employee.findUnique({
          where: { id: user.employeeId },
          select: { departmentId: true },
        });
        const allowed = doc.departments.some((d) => d.departmentId === emp?.departmentId);
        if (!allowed) return jsonError("Forbidden", 403);
      }
    }

    try {
      const fullPath = resolveUploadPath(doc.filePath);
      const fileStat = await stat(fullPath);
      const stream = createReadStream(fullPath);
      const webStream = Readable.toWeb(stream) as ReadableStream;

      return new Response(webStream, {
        headers: {
          "Content-Type": doc.fileType || "application/octet-stream",
          "Content-Length": String(fileStat.size),
          "Content-Disposition": `attachment; filename="${encodeURIComponent(doc.fileName)}"`,
        },
      });
    } catch {
      return jsonError("File not found on disk", 404);
    }
  });
}
