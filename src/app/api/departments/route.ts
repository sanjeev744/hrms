import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { cacheGetOrSet, cacheInvalidate } from "@/lib/server-cache";

const createSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
});

const updateSchema = createSchema.partial().extend({
  id: z.number().int(),
});

export async function GET(request: Request) {
  return withAuth(async () => {
    const { searchParams } = new URL(request.url);
    const activeOnly = searchParams.get("active") === "true";
    const cacheKey = `ref:departments:${activeOnly ? "active" : "all"}`;

    const items = await cacheGetOrSet(cacheKey, () =>
      prisma.department.findMany({
        where: {
          deletedAt: null,
          ...(activeOnly ? { isActive: true } : {}),
        },
        select: {
          id: true,
          name: true,
          code: true,
          description: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          _count: {
            select: {
              employees: { where: { deletedAt: null } },
              designations: { where: { deletedAt: null } },
            },
          },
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

    const existing = await prisma.department.findFirst({
      where: {
        deletedAt: null,
        OR: [
          { name: parsed.data.name },
          ...(parsed.data.code ? [{ code: parsed.data.code }] : []),
        ],
      },
    });
    if (existing) return jsonError("Department name or code already exists", 409);

    const dept = await prisma.department.create({
      data: {
        name: parsed.data.name,
        code: parsed.data.code ?? null,
        description: parsed.data.description ?? null,
        isActive: parsed.data.isActive ?? true,
      },
    });

    cacheInvalidate("ref:departments:", true);

    await createAuditLog({
      userId: user.id,
      action: "CREATE_DEPARTMENT",
      entityType: "Department",
      entityId: String(dept.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(dept, 201);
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
    const existing = await prisma.department.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) return jsonError("Department not found", 404);

    const dept = await prisma.department.update({
      where: { id },
      data,
    });

    cacheInvalidate("ref:departments:", true);

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_DEPARTMENT",
      entityType: "Department",
      entityId: String(id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(dept);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
