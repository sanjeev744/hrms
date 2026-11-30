import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { writeAssetAudit } from "@/lib/assets";
import { generateAssetHandoverPdf } from "@/lib/asset-pdf";
import { resolveUploadPath } from "@/lib/files";
import { readFile } from "fs/promises";

type Ctx = { params: { id: string } };

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const assetId = Number(ctx.params.id);
    const body = await request.json().catch(() => ({}));
    const assignmentId = Number(body.assignmentId);

    const asset = await prisma.asset.findFirst({
      where: { id: assetId, deletedAt: null },
      include: { currentAssignment: true },
    });
    if (!asset) return jsonError("Asset not found", 404);

    const targetId = assignmentId || asset.currentAssignmentId;
    if (!targetId) return jsonError("No assignment found for handover PDF", 400);

    const assignment = await prisma.assetAssignment.findFirst({
      where: { id: targetId, assetId },
    });
    if (!assignment) return jsonError("Assignment not found", 404);

    const pdf = await generateAssetHandoverPdf(assignment.id);
    await writeAssetAudit({
      assetId,
      userId: user.id,
      action: "GENERATE_HANDOVER_PDF",
      details: { assignmentId: assignment.id, path: pdf.relativePath },
      ipAddress: getClientIp(request),
    });

    return jsonOk({
      assignmentId: assignment.id,
      fileName: pdf.fileName,
      path: pdf.relativePath,
      url: `/api/assets/${assetId}/handover-pdf?assignmentId=${assignment.id}`,
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function GET(request: Request, ctx: Ctx) {
  return withAuth(async () => {
    const assetId = Number(ctx.params.id);
    const { searchParams } = new URL(request.url);
    const assignmentId = Number(searchParams.get("assignmentId"));
    const download = searchParams.get("download") === "1";

    const assignment = await prisma.assetAssignment.findFirst({
      where: {
        assetId,
        ...(assignmentId ? { id: assignmentId } : { status: "ACTIVE" }),
      },
      orderBy: { id: "desc" },
    });
    if (!assignment) return jsonError("Assignment not found", 404);

    let relativePath = assignment.handoverPdfPath;
    if (!relativePath) {
      const generated = await generateAssetHandoverPdf(assignment.id);
      relativePath = generated.relativePath;
    }

    const buffer = await readFile(resolveUploadPath(relativePath));
    const fileName = relativePath.split("/").pop() || "handover.pdf";
    return new Response(buffer, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
      },
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
