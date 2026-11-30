import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { cacheGetOrSet, cacheInvalidate } from "@/lib/server-cache";

const createSchema = z.object({
  name: z.string().min(1),
  code: z.string().min(1),
  description: z.string().optional().nullable(),
  isPaid: z.boolean().optional(),
  annualAllocation: z.number().int().min(0).optional(),
  carryForward: z.boolean().optional(),
  maxCarryForward: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

const updateSchema = createSchema.partial().extend({
  id: z.number().int(),
});

export async function GET() {
  return withAuth(async () => {
    const types = await cacheGetOrSet("ref:leave-types", () =>
      prisma.leaveType.findMany({
        select: {
          id: true,
          name: true,
          code: true,
          description: true,
          isPaid: true,
          annualAllocation: true,
          carryForward: true,
          maxCarryForward: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { name: "asc" },
      })
    );
    return jsonOk(types);
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const existing = await prisma.leaveType.findFirst({
      where: {
        OR: [{ name: parsed.data.name }, { code: parsed.data.code }],
      },
    });
    if (existing) return jsonError("Leave type name or code already exists", 409);

    const type = await prisma.leaveType.create({
      data: {
        name: parsed.data.name,
        code: parsed.data.code,
        description: parsed.data.description ?? null,
        isPaid: parsed.data.isPaid ?? true,
        annualAllocation: parsed.data.annualAllocation ?? 0,
        carryForward: parsed.data.carryForward ?? false,
        maxCarryForward: parsed.data.maxCarryForward ?? 0,
        isActive: parsed.data.isActive ?? true,
      },
    });

    cacheInvalidate("ref:leave-types");

    await createAuditLog({
      userId: user.id,
      action: "CREATE_LEAVE_TYPE",
      entityType: "LeaveType",
      entityId: String(type.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(type, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function PUT(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const { id, ...data } = parsed.data;
    const existing = await prisma.leaveType.findUnique({ where: { id } });
    if (!existing) return jsonError("Leave type not found", 404);

    const type = await prisma.leaveType.update({
      where: { id },
      data,
    });

    cacheInvalidate("ref:leave-types");

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_LEAVE_TYPE",
      entityType: "LeaveType",
      entityId: String(id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(type);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
