import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { assetInclude, writeAssetAudit, writeAssetHistory } from "@/lib/assets";
import { parseDateInput } from "@/lib/utils";

type Ctx = { params: { id: string } };

const schema = z.object({
  employeeId: z.number().int(),
  assignedAt: z.string().optional(),
  expectedReturnAt: z.string().optional().nullable(),
  condition: z.string().min(1).default("Good"),
  accessories: z.string().optional().nullable(),
  remarks: z.string().optional().nullable(),
});

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const assetId = Number(ctx.params.id);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid assignment", 400, parsed.error.flatten());

    const asset = await prisma.asset.findFirst({
      where: { id: assetId, deletedAt: null },
    });
    if (!asset) return jsonError("Asset not found", 404);
    if (asset.currentAssignmentId || asset.status === "ASSIGNED") {
      return jsonError("Asset is already assigned. Return or transfer it first.", 400);
    }
    if (["RETIRED", "LOST"].includes(asset.status)) {
      return jsonError(`Cannot assign an asset with status ${asset.status}`, 400);
    }

    const employee = await prisma.employee.findFirst({
      where: { id: parsed.data.employeeId, deletedAt: null },
    });
    if (!employee) return jsonError("Employee not found", 404);

    const assignedAt = parsed.data.assignedAt
      ? new Date(parsed.data.assignedAt)
      : new Date();

    const assignment = await prisma.assetAssignment.create({
      data: {
        assetId,
        employeeId: employee.id,
        assignedAt,
        expectedReturnAt: parsed.data.expectedReturnAt
          ? parseDateInput(parsed.data.expectedReturnAt)
          : null,
        conditionAtAssign: parsed.data.condition,
        accessories: parsed.data.accessories || null,
        remarks: parsed.data.remarks || null,
        assignedById: user.id,
        status: "ACTIVE",
      },
    });

    const updated = await prisma.asset.update({
      where: { id: assetId },
      data: {
        status: "ASSIGNED",
        condition: parsed.data.condition,
        currentAssignmentId: assignment.id,
      },
      include: assetInclude(),
    });

    await writeAssetHistory({
      assetId,
      assignmentId: assignment.id,
      employeeId: employee.id,
      action: "ASSIGNED",
      fromStatus: asset.status,
      toStatus: "ASSIGNED",
      notes: parsed.data.remarks || null,
      performedById: user.id,
    });
    await writeAssetAudit({
      assetId,
      userId: user.id,
      action: "ASSIGN_ASSET",
      details: { employeeId: employee.id, assignmentId: assignment.id },
      ipAddress: getClientIp(request),
    });

    return jsonOk({ asset: updated, assignment }, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
