import { createReadStream } from "fs";
import { stat } from "fs/promises";
import { Readable } from "stream";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonError } from "@/lib/api";
import { canAccessEmployeeRecord } from "@/lib/permissions";
import { resolveUploadPath } from "@/lib/files";

type Ctx = { params: { id: string; docId: string } };

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const employeeId = Number(ctx.params.id);
    const docId = Number(ctx.params.docId);

    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) return jsonError("Employee not found", 404);
    if (!canAccessEmployeeRecord(user, employeeId, employee.userId)) {
      return jsonError("Forbidden", 403);
    }

    const doc = await prisma.employeeDocument.findFirst({
      where: {
        id: docId,
        employeeId,
        deletedAt: null,
        ...(user.role === "EMPLOYEE" ? { employeeVisible: true } : {}),
      },
    });
    if (!doc) return jsonError("Document not found", 404);
    if (doc.isSensitive && user.role === "EMPLOYEE") {
      // employees can still view if employeeVisible, already filtered
    }

    const fullPath = resolveUploadPath(doc.filePath);
    await stat(fullPath);
    const stream = createReadStream(fullPath);
    const webStream = Readable.toWeb(stream) as unknown as ReadableStream;

    return new Response(webStream, {
      headers: {
        "Content-Type": doc.fileType || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${doc.fileName}"`,
      },
    });
  });
}
