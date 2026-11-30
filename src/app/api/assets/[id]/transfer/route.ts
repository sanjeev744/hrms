import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { assetInclude, writeAssetAudit, writeAssetHistory } from "@/lib/assets";
import { parseDateInput } from "@/lib/utils";

type Ctx = { params: { id: string } };

const schema = z.object({
  employeeId: z.number().int(),
  condition: z.string().min(1).default("Good"),
  accessories: z.string().optional().nullable(),
  remarks: z.string().optional().nullable(),
  expectedReturnAt: z.string().optional().nullable(),
});

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const assetId = Number(ctx.params.id);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid transfer", 400, parsed.error.flatten());

    const asset = await prisma.asset.findFirst({
      where: { id: assetId, deletedAt: null },
      include: { currentAssignment: true },
    });
    if (!asset) return jsonError("Asset not found", 404);
    if (!asset.currentAssignment || asset.currentAssignment.status !== "ACTIVE") {
      return jsonError("Asset must be assigned before transfer", 400);
    }
    if (asset.currentAssignment.employeeId === parsed.data.employeeId) {
      return jsonError("Asset is already assigned to this employee", 400);
    }

    const employee = await prisma.employee.findFirst({
      where: { id: parsed.data.employeeId, deletedAt: null },
    });
    if (!employee) return jsonError("Employee not found", 404);

    const now = new Date();
    await prisma.assetAssignment.update({
      where: { id: asset.currentAssignment.id },
      data: {
        status: "TRANSFERRED",
        returnedAt: now,
        conditionAtReturn: parsed.data.condition,
        returnNotes: `Transferred to employee #${employee.id}`,
      },
    });

    const newAssignment = await prisma.assetAssignment.create({
      data: {
        assetId,
        employeeId: employee.id,
        assignedAt: now,
        expectedReturnAt: parsed.data.expectedReturnAt
          ? parseDateInput(parsed.data.expectedReturnAt)
          : null,
        conditionAtAssign: parsed.data.condition,
        accessories: parsed.data.accessories || asset.currentAssignment.accessories,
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
        currentAssignmentId: newAssignment.id,
      },
      include: assetInclude(),
    });

    await writeAssetHistory({
      assetId,
      assignmentId: newAssignment.id,
      employeeId: employee.id,
      action: "TRANSFERRED",
      fromStatus: "ASSIGNED",
      toStatus: "ASSIGNED",
      notes: `From employee #${asset.currentAssignment.employeeId} to #${employee.id}`,
      performedById: user.id,
    });
    await writeAssetAudit({
      assetId,
      userId: user.id,
      action: "TRANSFER_ASSET",
      details: {
        fromEmployeeId: asset.currentAssignment.employeeId,
        toEmployeeId: employee.id,
      },
      ipAddress: getClientIp(request),
    });

    return jsonOk({ asset: updated, assignment: newAssignment });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
