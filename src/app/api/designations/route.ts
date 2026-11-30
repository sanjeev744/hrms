import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { cacheGetOrSet, cacheInvalidate } from "@/lib/server-cache";

const createSchema = z.object({
  name: z.string().min(1),
  departmentId: z.number().int().optional().nullable(),
  description: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
});

const updateSchema = createSchema.partial().extend({
  id: z.number().int(),
});

export async function GET(request: Request) {
  return withAuth(async () => {
    const { searchParams } = new URL(request.url);
    const departmentId = searchParams.get("departmentId");
    const activeOnly = searchParams.get("active") === "true";
    const cacheKey = `ref:designations:${activeOnly ? "active" : "all"}:${departmentId || "all"}`;

    const items = await cacheGetOrSet(cacheKey, () =>
      prisma.designation.findMany({
        where: {
          deletedAt: null,
          ...(activeOnly ? { isActive: true } : {}),
          ...(departmentId ? { departmentId: parseInt(departmentId, 10) } : {}),
        },
        select: {
          id: true,
          name: true,
          departmentId: true,
          description: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          department: { select: { id: true, name: true, code: true } },
          _count: { select: { employees: { where: { deletedAt: null } } } },
        },
        orderBy: { name: "asc" },
      })
    );

    return jsonOk(items);
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const designation = await prisma.designation.create({
      data: {
        name: parsed.data.name,
        departmentId: parsed.data.departmentId ?? null,
        description: parsed.data.description ?? null,
        isActive: parsed.data.isActive ?? true,
      },
      include: { department: true },
    });

    cacheInvalidate("ref:designations:", true);

    await createAuditLog({
      userId: user.id,
      action: "CREATE_DESIGNATION",
      entityType: "Designation",
      entityId: String(designation.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(designation, 201);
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
    const existing = await prisma.designation.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) return jsonError("Designation not found", 404);

    const designation = await prisma.designation.update({
      where: { id },
      data,
      include: { department: true },
    });

    cacheInvalidate("ref:designations:", true);

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_DESIGNATION",
      entityType: "Designation",
      entityId: String(id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(designation);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
