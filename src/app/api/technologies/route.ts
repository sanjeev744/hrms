import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { cacheGetOrSet, cacheInvalidate } from "@/lib/server-cache";

const createSchema = z.object({
  name: z.string().min(1),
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
    const cacheKey = `ref:technologies:${activeOnly ? "active" : "all"}`;

    const withCounts = searchParams.get("counts") === "1" || searchParams.get("counts") === "true";
    const cacheKeyWithCounts = `${cacheKey}:counts=${withCounts ? "1" : "0"}`;

    const items = await cacheGetOrSet(cacheKeyWithCounts, async () => {
      if (!withCounts) {
        return prisma.technology.findMany({
          where: {
            deletedAt: null,
            ...(activeOnly ? { isActive: true } : {}),
          },
          select: {
            id: true,
            name: true,
            description: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { name: "asc" },
        });
      }

      return prisma.technology.findMany({
        where: {
          deletedAt: null,
          ...(activeOnly ? { isActive: true } : {}),
        },
        include: {
          _count: {
            select: {
              candidates: {
                where: { candidate: { deletedAt: null } },
              },
            },
          },
        },
        orderBy: { name: "asc" },
      });
    });

    return jsonOk(items);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const existing = await prisma.technology.findFirst({
      where: { name: parsed.data.name, deletedAt: null },
    });
    if (existing) return jsonError("Technology already exists", 409);

    const tech = await prisma.technology.create({
      data: {
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        isActive: parsed.data.isActive ?? true,
      },
    });

    cacheInvalidate("ref:technologies:", true);

    await createAuditLog({
      userId: user.id,
      action: "CREATE_TECHNOLOGY",
      entityType: "Technology",
      entityId: String(tech.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(tech, 201);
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
    const existing = await prisma.technology.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) return jsonError("Technology not found", 404);

    const tech = await prisma.technology.update({
      where: { id },
      data,
    });

    cacheInvalidate("ref:technologies:", true);

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_TECHNOLOGY",
      entityType: "Technology",
      entityId: String(id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(tech);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
