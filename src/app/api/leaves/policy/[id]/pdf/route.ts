import { createReadStream } from "fs";
import { mkdir, writeFile, stat } from "fs/promises";
import path from "path";
import { Readable } from "stream";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { getUploadRoot, resolveUploadPath, validateUpload } from "@/lib/files";
import { createAuditLog } from "@/lib/audit";
import { writeLeavePolicyAudit } from "@/lib/leave-policy";

type Ctx = { params: Promise<{ id: string }> } | { params: { id: string } };

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const policy = await prisma.companyLeavePolicy.findUnique({ where: { id } });
    if (!policy) return jsonError("Policy not found", 404);

    const isHr = user.role === "SUPER_ADMIN" || user.role === "HR_MANAGER";
    if (!isHr && policy.status !== "ACTIVE" && policy.status !== "ARCHIVED") {
      return jsonError("Forbidden", 403);
    }
    if (!policy.pdfPath) return jsonError("No PDF attached", 404);

    try {
      const fullPath = resolveUploadPath(policy.pdfPath);
      const fileStat = await stat(fullPath);
      const stream = createReadStream(fullPath);
      const webStream = Readable.toWeb(stream) as ReadableStream;
      const fileName = path.basename(policy.pdfPath);

      return new Response(webStream, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": String(fileStat.size),
          "Content-Disposition": `inline; filename="${encodeURIComponent(fileName)}"`,
        },
      });
    } catch {
      return jsonError("PDF file not found on disk", 404);
    }
  });
}

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const policy = await prisma.companyLeavePolicy.findUnique({ where: { id } });
    if (!policy) return jsonError("Policy not found", 404);

    const form = await request.formData();
    const file = form.get("file") || form.get("pdf");
    if (!(file instanceof File) || file.size === 0) {
      return jsonError("Please upload a PDF file", 400);
    }

    const validation = validateUpload(file);
    if (!validation.ok) return jsonError(validation.error, 400);
    if (validation.ext !== ".pdf") return jsonError("Only PDF files are allowed", 400);

    const folder = "policies";
    const dir = path.join(getUploadRoot(), folder);
    await mkdir(dir, { recursive: true });

    const safeName = `leave-policy-${id}-${Date.now()}.pdf`;
    const relativePath = path.join(folder, safeName).replace(/\\/g, "/");
    const buffer = Buffer.from(await file.arrayBuffer());
    await writeFile(path.join(getUploadRoot(), relativePath), buffer);

    const updated = await prisma.companyLeavePolicy.update({
      where: { id },
      data: { pdfPath: relativePath },
    });

    await writeLeavePolicyAudit({
      policyId: id,
      actorUserId: user.id,
      action: "UPLOAD_POLICY_PDF",
      entityType: "CompanyLeavePolicy",
      entityId: id,
      before: { pdfPath: policy.pdfPath },
      after: { pdfPath: relativePath },
    });

    await createAuditLog({
      userId: user.id,
      action: "UPLOAD_LEAVE_POLICY_PDF",
      entityType: "CompanyLeavePolicy",
      entityId: String(id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(updated);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
