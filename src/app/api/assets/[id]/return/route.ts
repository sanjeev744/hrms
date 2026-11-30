import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { assetInclude, writeAssetAudit, writeAssetHistory } from "@/lib/assets";

type Ctx = { params: { id: string } };

const schema = z.object({
  returnedAt: z.string().optional(),
  condition: z.string().min(1),
  returnNotes: z.string().optional().nullable(),
  markAvailable: z.boolean().optional().default(true),
});

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const assetId = Number(ctx.params.id);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid return payload", 400, parsed.error.flatten());

    const asset = await prisma.asset.findFirst({
      where: { id: assetId, deletedAt: null },
      include: { currentAssignment: true },
    });
    if (!asset) return jsonError("Asset not found", 404);
    if (!asset.currentAssignment || asset.currentAssignment.status !== "ACTIVE") {
      return jsonError("No active assignment to return", 400);
    }

    const returnedAt = parsed.data.returnedAt ? new Date(parsed.data.returnedAt) : new Date();
    const nextStatus = parsed.data.markAvailable ? "AVAILABLE" : "RETURNED";

    await prisma.assetAssignment.update({
      where: { id: asset.currentAssignment.id },
      data: {
        status: "RETURNED",
        returnedAt,
        conditionAtReturn: parsed.data.condition,
        returnNotes: parsed.data.returnNotes || null,
      },
    });

    const updated = await prisma.asset.update({
      where: { id: assetId },
      data: {
        status: nextStatus,
        condition: parsed.data.condition,
        currentAssignmentId: null,
      },
      include: assetInclude(),
    });

    await writeAssetHistory({
      assetId,
      assignmentId: asset.currentAssignment.id,
      employeeId: asset.currentAssignment.employeeId,
      action: "RETURNED",
      fromStatus: "ASSIGNED",
      toStatus: nextStatus,
      notes: parsed.data.returnNotes || null,
      performedById: user.id,
    });
    await writeAssetAudit({
      assetId,
      userId: user.id,
      action: "RETURN_ASSET",
      details: { assignmentId: asset.currentAssignment.id, nextStatus },
      ipAddress: getClientIp(request),
    });

    return jsonOk(updated);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
