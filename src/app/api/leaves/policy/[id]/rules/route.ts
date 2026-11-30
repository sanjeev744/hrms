import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import {
  defaultLeavePolicyRules,
  mergePolicyRules,
  writeLeavePolicyAudit,
} from "@/lib/leave-policy";

type Ctx = { params: Promise<{ id: string }> } | { params: { id: string } };

const rulesSchema = z.record(z.string(), z.unknown());

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const policy = await prisma.companyLeavePolicy.findUnique({
      where: { id },
      include: { rules: true },
    });
    if (!policy) return jsonError("Policy not found", 404);

    const isHr = user.role === "SUPER_ADMIN" || user.role === "HR_MANAGER";
    if (!isHr && policy.status !== "ACTIVE") {
      return jsonError("Forbidden", 403);
    }

    return jsonOk({
      policyId: policy.id,
      rules: mergePolicyRules(policy.rules?.rules),
    });
  });
}

export async function PUT(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const body = await request.json();
    const parsed = rulesSchema.safeParse(body.rules ?? body);
    if (!parsed.success) return jsonError("Invalid rules", 400, parsed.error.flatten());

    const policy = await prisma.companyLeavePolicy.findUnique({
      where: { id },
      include: { rules: true },
    });
    if (!policy) return jsonError("Policy not found", 404);

    const merged = mergePolicyRules({
      ...defaultLeavePolicyRules,
      ...parsed.data,
    });

    const updated = await prisma.leavePolicyRule.upsert({
      where: { policyId: id },
      create: { policyId: id, rules: merged },
      update: { rules: merged },
    });

    await writeLeavePolicyAudit({
      policyId: id,
      actorUserId: user.id,
      action: "UPDATE_POLICY_RULES",
      entityType: "LeavePolicyRule",
      entityId: updated.id,
      before: policy.rules?.rules,
      after: merged,
    });

    return jsonOk({ policyId: id, rules: merged });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
