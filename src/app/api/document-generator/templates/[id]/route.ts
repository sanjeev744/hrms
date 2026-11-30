import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canManageDocumentTemplates, canGenerateDocuments } from "@/lib/permissions";
import { cacheInvalidate } from "@/lib/server-cache";

type Ctx = { params: { id: string } };

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canGenerateDocuments(user)) return jsonError("Forbidden", 403);
    const id = Number(ctx.params.id);
    const item = await prisma.documentTemplate.findUnique({
      where: { id },
      include: {
        versions: { orderBy: { version: "desc" }, take: 20, include: { editedBy: { select: { email: true } } } },
      },
    });
    if (!item) return jsonError("Template not found", 404);
    return jsonOk(item);
  });
}

const updateSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  category: z.string().optional(),
  description: z.string().optional().nullable(),
  content: z.string().min(10).optional(),
  isActive: z.boolean().optional(),
  changeNote: z.string().optional().nullable(),
});

export async function PUT(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManageDocumentTemplates(user)) return jsonError("Forbidden", 403);
    const id = Number(ctx.params.id);
    const body = updateSchema.parse(await request.json());
    const existing = await prisma.documentTemplate.findUnique({ where: { id } });
    if (!existing) return jsonError("Template not found", 404);

    const nextVersion = body.content && body.content !== existing.content ? existing.version + 1 : existing.version;

    const updated = await prisma.documentTemplate.update({
      where: { id },
      data: {
        name: body.name ?? existing.name,
        category: body.category ?? existing.category,
        description: body.description === undefined ? existing.description : body.description,
        content: body.content ?? existing.content,
        isActive: body.isActive ?? existing.isActive,
        version: nextVersion,
      },
    });

    if (body.content && body.content !== existing.content) {
      await prisma.documentTemplateVersion.create({
        data: {
          templateId: id,
          version: nextVersion,
          content: body.content,
          changeNote: body.changeNote || "Template updated",
          editedById: user.id,
        },
      });
    }

    cacheInvalidate("ref:document-templates:", true);
    return jsonOk(updated);
  });
}
