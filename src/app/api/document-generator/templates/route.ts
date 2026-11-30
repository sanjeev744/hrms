import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canManageDocumentTemplates, canGenerateDocuments } from "@/lib/permissions";
import { ensureDocumentSeeds } from "@/lib/document-generator";
import { cacheGetOrSet, cacheInvalidate } from "@/lib/server-cache";

export async function GET() {
  return withAuth(async ({ user }) => {
    if (!canGenerateDocuments(user) && user.role !== "EMPLOYEE") {
      return jsonError("Forbidden", 403);
    }
    await ensureDocumentSeeds();
    const scope = user.role === "EMPLOYEE" ? "active" : "all";
    const items = await cacheGetOrSet(`ref:document-templates:${scope}`, () =>
      prisma.documentTemplate.findMany({
        where: user.role === "EMPLOYEE" ? { isActive: true } : undefined,
        orderBy: { name: "asc" },
        // Keep content: list UIs seed the editor from this response (no design/feature change).
        select: {
          id: true,
          code: true,
          name: true,
          category: true,
          description: true,
          content: true,
          isSystem: true,
          isActive: true,
          version: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { versions: true, documents: true } },
        },
      })
    );
    return jsonOk(items);
  });
}

const createSchema = z.object({
  code: z.string().min(2).max(50),
  name: z.string().min(2).max(150),
  category: z.string().default("CUSTOM"),
  description: z.string().optional().nullable(),
  content: z.string().min(10),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canManageDocumentTemplates(user)) return jsonError("Forbidden", 403);
    const body = createSchema.parse(await request.json());
    const code = body.code.toUpperCase().replace(/\s+/g, "_");
    const exists = await prisma.documentTemplate.findUnique({ where: { code } });
    if (exists) return jsonError("Template code already exists", 400);

    const created = await prisma.documentTemplate.create({
      data: {
        code,
        name: body.name,
        category: body.category || "CUSTOM",
        description: body.description,
        content: body.content,
        isSystem: false,
        isActive: true,
        version: 1,
      },
    });
    await prisma.documentTemplateVersion.create({
      data: {
        templateId: created.id,
        version: 1,
        content: body.content,
        changeNote: "Initial version",
        editedById: user.id,
      },
    });
    cacheInvalidate("ref:document-templates:", true);
    return jsonOk(created, 201);
  });
}
