import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> } | { params: { id: string } };

const updateSchema = z.object({
  fullName: z.string().min(1).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional().nullable(),
  primaryTechnologyId: z.number().int().optional().nullable(),
  technologyIds: z.array(z.number().int()).optional(),
  additionalSkills: z.string().optional().nullable(),
  totalExperience: z.number().optional().nullable(),
  relevantExperience: z.number().optional().nullable(),
  currentCompany: z.string().optional().nullable(),
  currentDesignation: z.string().optional().nullable(),
  education: z.string().optional().nullable(),
  currentSalary: z.number().optional().nullable(),
  expectedSalary: z.number().optional().nullable(),
  noticePeriodDays: z.number().int().optional().nullable(),
  currentLocation: z.string().optional().nullable(),
  preferredLocation: z.string().optional().nullable(),
  applicationSource: z.string().optional().nullable(),
  hrRemarks: z.string().optional().nullable(),
  status: z
    .enum([
      "PENDING_REVIEW",
      "RESUME_RECEIVED",
      "SCREENING",
      "SHORTLISTED",
      "INTERVIEW_SCHEDULED",
      "INTERVIEW_COMPLETED",
      "SELECTED",
      "REJECTED",
      "HIRED",
    ])
    .optional(),
  hiredEmployeeId: z.number().int().optional().nullable(),
  googleDriveFileId: z.string().optional().nullable(),
  googleDriveUrl: z.string().optional().nullable(),
});

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async () => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const candidate = await prisma.candidate.findFirst({
      where: { id, deletedAt: null },
      include: {
        technologies: { include: { technology: true } },
        resumes: { where: { deletedAt: null }, orderBy: { version: "desc" } },
        interviews: {
          include: {
            interviewer: { select: { id: true, email: true } },
            feedbacks: true,
          },
          orderBy: { scheduledAt: "desc" },
        },
        hiredEmployee: {
          select: { id: true, employeeCode: true, firstName: true, lastName: true },
        },
      },
    });

    if (!candidate) return jsonError("Candidate not found", 404);
    return jsonOk(candidate);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function PUT(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const existing = await prisma.candidate.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) return jsonError("Candidate not found", 404);

    const body = await request.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const data = parsed.data;

    if (data.email || data.phone) {
      const email = data.email?.toLowerCase();
      const dup = await prisma.candidate.findFirst({
        where: {
          deletedAt: null,
          id: { not: id },
          OR: [
            ...(email ? [{ email }] : []),
            ...(data.phone ? [{ phone: data.phone }] : []),
          ],
        },
      });
      if (dup) {
        return jsonError("Another candidate already uses this email or phone", 409);
      }
    }

    const { technologyIds, ...rest } = data;

    const candidate = await prisma.$transaction(async (tx) => {
      if (technologyIds) {
        await tx.candidateTechnology.deleteMany({ where: { candidateId: id } });
        if (technologyIds.length) {
          await tx.candidateTechnology.createMany({
            data: technologyIds.map((technologyId) => ({ candidateId: id, technologyId })),
          });
        }
      }

      return tx.candidate.update({
        where: { id },
        data: {
          ...rest,
          email: rest.email ? rest.email.toLowerCase() : undefined,
        },
        include: {
          technologies: { include: { technology: true } },
        },
      });
    });

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_CANDIDATE",
      entityType: "Candidate",
      entityId: String(id),
      details: { status: data.status },
      ipAddress: getClientIp(request),
    });

    return jsonOk(candidate);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function DELETE(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const id = parseInt(params.id, 10);
    if (Number.isNaN(id)) return jsonError("Invalid id", 400);

    const existing = await prisma.candidate.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, fullName: true, status: true, candidateCode: true },
    });
    if (!existing) return jsonError("Candidate not found", 404);

    if (existing.status === "HIRED") {
      return jsonError(
        "Hired candidates cannot be deleted. Manage the linked employee record instead.",
        400
      );
    }

    const deletedAt = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.candidateResume.updateMany({
        where: { candidateId: id, deletedAt: null },
        data: { deletedAt },
      });
      await tx.candidate.update({
        where: { id },
        data: { deletedAt },
      });
    });

    await createAuditLog({
      userId: user.id,
      action: "DELETE_CANDIDATE",
      entityType: "Candidate",
      entityId: String(id),
      details: {
        candidateCode: existing.candidateCode,
        fullName: existing.fullName,
      },
      ipAddress: getClientIp(request),
    });

    return jsonOk({ ok: true });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
