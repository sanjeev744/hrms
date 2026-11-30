import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";

type Ctx = { params: { id: string } };

const updateSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  department: z.string().max(150).optional().nullable(),
  location: z.string().max(150).optional().nullable(),
  employmentType: z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN"]).optional(),
  experienceMin: z.number().nonnegative().optional().nullable(),
  experienceMax: z.number().nonnegative().optional().nullable(),
  technologyId: z.number().int().optional().nullable(),
  skills: z.string().optional().nullable(),
  description: z.string().min(10).optional(),
  responsibilities: z.string().optional().nullable(),
  requirements: z.string().optional().nullable(),
  benefits: z.string().optional().nullable(),
  salaryRange: z.string().max(100).optional().nullable(),
  applyEmail: z.string().email().optional().nullable().or(z.literal("")),
  applyUrl: z.string().url().optional().nullable().or(z.literal("")),
  status: z.enum(["OPEN", "CLOSED", "DRAFT"]).optional(),
});

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async () => {
    const id = Number(ctx.params.id);
    const item = await prisma.jobOpening.findFirst({
      where: { id, deletedAt: null },
      include: {
        technology: { select: { id: true, name: true } },
        emailLogs: {
          take: 20,
          orderBy: { id: "desc" },
          include: {
            candidate: { select: { id: true, fullName: true, email: true, candidateCode: true } },
          },
        },
      },
    });
    if (!item) return jsonError("Job opening not found", 404);
    return jsonOk(item);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function PUT(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = Number(ctx.params.id);
    const existing = await prisma.jobOpening.findFirst({ where: { id, deletedAt: null } });
    if (!existing) return jsonError("Job opening not found", 404);

    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const updated = await prisma.jobOpening.update({
      where: { id },
      data: {
        ...parsed.data,
        applyEmail: parsed.data.applyEmail === "" ? null : parsed.data.applyEmail,
        applyUrl: parsed.data.applyUrl === "" ? null : parsed.data.applyUrl,
      },
      include: { technology: { select: { id: true, name: true } } },
    });

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_JOB_OPENING",
      entityType: "JobOpening",
      entityId: String(id),
      details: parsed.data,
      ipAddress: getClientIp(request),
    });

    return jsonOk(updated);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function DELETE(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = Number(ctx.params.id);
    const existing = await prisma.jobOpening.findFirst({ where: { id, deletedAt: null } });
    if (!existing) return jsonError("Job opening not found", 404);

    await prisma.jobOpening.update({
      where: { id },
      data: { deletedAt: new Date(), status: "CLOSED" },
    });

    await createAuditLog({
      userId: user.id,
      action: "DELETE_JOB_OPENING",
      entityType: "JobOpening",
      entityId: String(id),
      ipAddress: getClientIp(request),
    });

    return jsonOk({ ok: true });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
