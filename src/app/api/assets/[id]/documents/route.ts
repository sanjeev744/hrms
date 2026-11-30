import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { saveUpload } from "@/lib/files";
import { canManageAssets, writeAssetAudit } from "@/lib/assets";

type Ctx = { params: { id: string } };

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const assetId = Number(ctx.params.id);
    const asset = await prisma.asset.findFirst({
      where: { id: assetId, deletedAt: null },
      include: { currentAssignment: true },
    });
    if (!asset) return jsonError("Asset not found", 404);
    if (!canManageAssets(user) && asset.currentAssignment?.employeeId !== user.employeeId) {
      return jsonError("Forbidden", 403);
    }
    const items = await prisma.assetDocument.findMany({
      where: { assetId },
      orderBy: { createdAt: "desc" },
    });
    return jsonOk({
      items: items.map((d) => ({ ...d, url: `/api/files/${d.filePath}` })),
    });
  });
}

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const assetId = Number(ctx.params.id);
    const asset = await prisma.asset.findFirst({ where: { id: assetId, deletedAt: null } });
    if (!asset) return jsonError("Asset not found", 404);

    const form = await request.formData();
    const file = form.get("file");
    const title = String(form.get("title") || "").trim() || "Asset document";
    if (!(file instanceof File)) return jsonError("File required", 400);

    const saved = await saveUpload(file, `assets/${assetId}`);
    if (!saved.ok) return jsonError(saved.error, 400);

    const doc = await prisma.assetDocument.create({
      data: {
        assetId,
        title,
        fileName: saved.fileName,
        filePath: saved.filePath,
        fileType: saved.fileType,
        fileSize: saved.fileSize,
        uploadedById: user.id,
      },
    });

    await writeAssetAudit({
      assetId,
      userId: user.id,
      action: "UPLOAD_ASSET_DOCUMENT",
      details: { documentId: doc.id, title },
      ipAddress: getClientIp(request),
    });

    return jsonOk({ ...doc, url: `/api/files/${doc.filePath}` }, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
