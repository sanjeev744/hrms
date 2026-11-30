import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { writeLeavePolicyAudit } from "@/lib/leave-policy";

type Ctx = { params: Promise<{ id: string }> } | { params: { id: string } };

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const policy = await prisma.companyLeavePolicy.findUnique({ where: { id } });
    if (!policy) return jsonError("Policy not found", 404);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.companyLeavePolicy.updateMany({
        where: { status: "ACTIVE", id: { not: id } },
        data: { status: "ARCHIVED" },
      });
      return tx.companyLeavePolicy.update({
        where: { id },
        data: { status: "ACTIVE" },
        include: { rules: true },
      });
    });

    await writeLeavePolicyAudit({
      policyId: id,
      actorUserId: user.id,
      action: "ACTIVATE_POLICY",
      entityType: "CompanyLeavePolicy",
      entityId: id,
      before: { status: policy.status },
      after: { status: "ACTIVE" },
    });

    await createAuditLog({
      userId: user.id,
      action: "ACTIVATE_LEAVE_POLICY",
      entityType: "CompanyLeavePolicy",
      entityId: String(id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(updated);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
