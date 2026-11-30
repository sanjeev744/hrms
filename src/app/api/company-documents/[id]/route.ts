import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";

type Ctx = { params: { id: string } };

export async function PUT(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = Number(ctx.params.id);
    const body = await request.json();
    const updated = await prisma.companyDocument.update({
      where: { id },
      data: {
        title: body.title,
        description: body.description,
        categoryId: body.categoryId,
        visibility: body.visibility,
        isArchived: body.isArchived,
      },
    });

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_COMPANY_DOCUMENT",
      entityType: "CompanyDocument",
      entityId: String(id),
    });

    return jsonOk(updated);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function DELETE(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = Number(ctx.params.id);
    const updated = await prisma.companyDocument.update({
      where: { id },
      data: { isArchived: true, deletedAt: new Date() },
    });

    await createAuditLog({
      userId: user.id,
      action: "ARCHIVE_COMPANY_DOCUMENT",
      entityType: "CompanyDocument",
      entityId: String(id),
    });

    return jsonOk(updated);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
