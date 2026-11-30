import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";

const createSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
});

export async function GET() {
  return withAuth(async () => {
    const items = await prisma.documentCategory.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
    });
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

    const existing = await prisma.documentCategory.findFirst({
      where: { name: parsed.data.name, deletedAt: null },
    });
    if (existing) return jsonError("Category already exists", 409);

    const category = await prisma.documentCategory.create({
      data: {
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        isActive: parsed.data.isActive ?? true,
      },
    });

    await createAuditLog({
      userId: user.id,
      action: "CREATE_DOCUMENT_CATEGORY",
      entityType: "DocumentCategory",
      entityId: String(category.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(category, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
