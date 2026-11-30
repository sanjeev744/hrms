import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { parseDateInput } from "@/lib/utils";
import { createAuditLog } from "@/lib/audit";
import {
  defaultLeavePolicyRules,
  getLeaveYearBounds,
  writeLeavePolicyAudit,
} from "@/lib/leave-policy";

const createSchema = z.object({
  companyName: z.string().min(1).optional(),
  name: z.string().min(1),
  version: z.string().min(1),
  leaveYearKey: z.string().regex(/^\d{4}-\d{4}$/),
  effectiveFrom: z.string().optional(),
  effectiveTo: z.string().optional().nullable(),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
  pdfPath: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  rules: z.record(z.string(), z.unknown()).optional(),
});

const updateSchema = createSchema.partial().extend({
  id: z.number().int(),
});

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const leaveYearKey = searchParams.get("leaveYearKey");
    const activeOnly = searchParams.get("active") === "1";

    const isHr = user.role === "SUPER_ADMIN" || user.role === "HR_MANAGER";

    if (!isHr || activeOnly) {
      const active = await prisma.companyLeavePolicy.findFirst({
        where: { status: "ACTIVE" },
        include: { rules: true },
        orderBy: { effectiveFrom: "desc" },
      });
      return jsonOk({
        items: active
          ? [
              {
                id: active.id,
                companyName: active.companyName,
                name: active.name,
                version: active.version,
                leaveYearKey: active.leaveYearKey,
                status: active.status,
                pdfPath: active.pdfPath,
                effectiveFrom: active.effectiveFrom,
                effectiveTo: active.effectiveTo,
                notes: isHr ? active.notes : undefined,
                rules: isHr ? active.rules?.rules : undefined,
              },
            ]
          : [],
      });
    }

    const items = await prisma.companyLeavePolicy.findMany({
      where: {
        ...(status ? { status: status as "DRAFT" | "ACTIVE" | "ARCHIVED" } : {}),
        ...(leaveYearKey ? { leaveYearKey } : {}),
      },
      include: { rules: true, createdBy: { select: { id: true, email: true } } },
      orderBy: [{ leaveYearKey: "desc" }, { createdAt: "desc" }],
    });

    return jsonOk({ items });
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return jsonError("Invalid input", 400, parsed.error.flatten());

    const data = parsed.data;
    const bounds = getLeaveYearBounds(data.leaveYearKey);
    const effectiveFrom = data.effectiveFrom
      ? parseDateInput(data.effectiveFrom)
      : bounds.start;
    const effectiveTo = data.effectiveTo ? parseDateInput(data.effectiveTo) : bounds.end;
    const status = data.status || "DRAFT";

    if (status === "ACTIVE") {
      await prisma.companyLeavePolicy.updateMany({
        where: { status: "ACTIVE" },
        data: { status: "ARCHIVED" },
      });
    }

    const policy = await prisma.companyLeavePolicy.create({
      data: {
        companyName: data.companyName || "Ekrocx Technologies",
        name: data.name,
        version: data.version,
        leaveYearKey: data.leaveYearKey,
        effectiveFrom,
        effectiveTo,
        status,
        pdfPath: data.pdfPath ?? null,
        notes: data.notes ?? null,
        createdById: user.id,
        rules: {
          create: {
            rules: (data.rules as object) || defaultLeavePolicyRules,
          },
        },
      },
      include: { rules: true },
    });

    await writeLeavePolicyAudit({
      policyId: policy.id,
      actorUserId: user.id,
      action: "CREATE_POLICY",
      entityType: "CompanyLeavePolicy",
      entityId: policy.id,
      after: policy,
    });

    await createAuditLog({
      userId: user.id,
      action: "CREATE_LEAVE_POLICY",
      entityType: "CompanyLeavePolicy",
      entityId: String(policy.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(policy, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function PUT(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) return jsonError("Invalid input", 400, parsed.error.flatten());

    const { id, rules, ...rest } = parsed.data;
    const existing = await prisma.companyLeavePolicy.findUnique({
      where: { id },
      include: { rules: true },
    });
    if (!existing) return jsonError("Policy not found", 404);

    if (rest.status === "ACTIVE" && existing.status !== "ACTIVE") {
      await prisma.companyLeavePolicy.updateMany({
        where: { status: "ACTIVE", id: { not: id } },
        data: { status: "ARCHIVED" },
      });
    }

    const policy = await prisma.companyLeavePolicy.update({
      where: { id },
      data: {
        ...(rest.companyName !== undefined ? { companyName: rest.companyName } : {}),
        ...(rest.name !== undefined ? { name: rest.name } : {}),
        ...(rest.version !== undefined ? { version: rest.version } : {}),
        ...(rest.leaveYearKey !== undefined ? { leaveYearKey: rest.leaveYearKey } : {}),
        ...(rest.effectiveFrom !== undefined
          ? { effectiveFrom: parseDateInput(rest.effectiveFrom) }
          : {}),
        ...(rest.effectiveTo !== undefined
          ? { effectiveTo: rest.effectiveTo ? parseDateInput(rest.effectiveTo) : null }
          : {}),
        ...(rest.status !== undefined ? { status: rest.status } : {}),
        ...(rest.pdfPath !== undefined ? { pdfPath: rest.pdfPath } : {}),
        ...(rest.notes !== undefined ? { notes: rest.notes } : {}),
        ...(rules
          ? {
              rules: {
                upsert: {
                  create: { rules: rules as object },
                  update: { rules: rules as object },
                },
              },
            }
          : {}),
      },
      include: { rules: true },
    });

    await writeLeavePolicyAudit({
      policyId: policy.id,
      actorUserId: user.id,
      action: "UPDATE_POLICY",
      entityType: "CompanyLeavePolicy",
      entityId: policy.id,
      before: existing,
      after: policy,
    });

    return jsonOk(policy);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
