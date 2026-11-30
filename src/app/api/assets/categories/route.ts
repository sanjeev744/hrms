import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { ensureDefaultAssetCategories, writeAssetAudit } from "@/lib/assets";

export async function GET() {
  return withAuth(async () => {
    await ensureDefaultAssetCategories();
    const items = await prisma.assetCategory.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    return jsonOk({ items });
  });
}

const createSchema = z.object({
  name: z.string().min(2).max(120),
  code: z.string().min(2).max(50).regex(/^[A-Z0-9_]+$/i, "Code must be alphanumeric"),
  description: z.string().optional().nullable(),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid category", 400, parsed.error.flatten());

    const code = parsed.data.code.toUpperCase();
    const exists = await prisma.assetCategory.findFirst({
      where: { OR: [{ code }, { name: parsed.data.name }] },
    });
    if (exists) return jsonError("Category name or code already exists", 400);

    const cat = await prisma.assetCategory.create({
      data: {
        name: parsed.data.name,
        code,
        description: parsed.data.description || null,
        isSystem: false,
        isActive: true,
        sortOrder: 100,
      },
    });

    await writeAssetAudit({
      userId: user.id,
      action: "CREATE_ASSET_CATEGORY",
      details: { categoryId: cat.id, code },
      ipAddress: getClientIp(request),
    });

    return jsonOk(cat, 201);
  }, ["SUPER_ADMIN"]);
}
