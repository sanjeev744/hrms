import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";

const jobSchema = z.object({
  title: z.string().min(2).max(200),
  department: z.string().max(150).optional().nullable(),
  location: z.string().max(150).optional().nullable(),
  employmentType: z
    .enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN"])
    .optional()
    .default("FULL_TIME"),
  experienceMin: z.number().nonnegative().optional().nullable(),
  experienceMax: z.number().nonnegative().optional().nullable(),
  technologyId: z.number().int().optional().nullable(),
  skills: z.string().optional().nullable(),
  description: z.string().min(10),
  responsibilities: z.string().optional().nullable(),
  requirements: z.string().optional().nullable(),
  benefits: z.string().optional().nullable(),
  salaryRange: z.string().max(100).optional().nullable(),
  applyEmail: z.string().email().optional().nullable().or(z.literal("")),
  applyUrl: z.string().url().optional().nullable().or(z.literal("")),
  status: z.enum(["OPEN", "CLOSED", "DRAFT"]).optional().default("OPEN"),
});

export async function GET(request: Request) {
  return withAuth(async () => {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || "OPEN";
    const where: Prisma.JobOpeningWhereInput = {
      deletedAt: null,
      ...(status !== "ALL" ? { status } : {}),
    };

    const items = await prisma.jobOpening.findMany({
      where,
      include: {
        technology: { select: { id: true, name: true } },
        _count: { select: { emailLogs: true } },
      },
      orderBy: { id: "desc" },
      take: 100,
    });

    return jsonOk({ items });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const parsed = jobSchema.safeParse(await request.json());
    if (!parsed.success) {
      return jsonError("Invalid job opening data", 400, parsed.error.flatten());
    }

    const data = parsed.data;
    const created = await prisma.jobOpening.create({
      data: {
        title: data.title,
        department: data.department || null,
        location: data.location || null,
        employmentType: data.employmentType || "FULL_TIME",
        experienceMin: data.experienceMin ?? null,
        experienceMax: data.experienceMax ?? null,
        technologyId: data.technologyId || null,
        skills: data.skills || null,
        description: data.description,
        responsibilities: data.responsibilities || null,
        requirements: data.requirements || null,
        benefits: data.benefits || null,
        salaryRange: data.salaryRange || null,
        applyEmail: data.applyEmail || null,
        applyUrl: data.applyUrl || null,
        status: data.status || "OPEN",
        createdById: user.id,
      },
      include: {
        technology: { select: { id: true, name: true } },
      },
    });

    await createAuditLog({
      userId: user.id,
      action: "CREATE_JOB_OPENING",
      entityType: "JobOpening",
      entityId: String(created.id),
      details: { title: created.title },
      ipAddress: getClientIp(request),
    });

    return jsonOk(created, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
