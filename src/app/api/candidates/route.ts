import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { generateCandidateCode } from "@/lib/employee-id";
import { createAuditLog } from "@/lib/audit";

const createSchema = z.object({
  fullName: z.string().min(1),
  email: z.string().email(),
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
  googleDriveFileId: z.string().optional().nullable(),
  googleDriveUrl: z.string().optional().nullable(),
  googleDriveFileName: z.string().optional().nullable(),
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
});

export async function GET(request: Request) {
  return withAuth(async () => {
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "20", 10)));
    const search =
      searchParams.get("search")?.trim() ||
      searchParams.get("q")?.trim() ||
      "";
    const status = searchParams.get("status");
    const technologyId = searchParams.get("technologyId");

    const where: Prisma.CandidateWhereInput = { deletedAt: null };

    if (search) {
      where.OR = [
        { fullName: { contains: search } },
        { email: { contains: search } },
        { phone: { contains: search } },
        { candidateCode: { contains: search } },
      ];
    }
    if (status) where.status = status as Prisma.EnumCandidateStatusFilter["equals"];
    if (technologyId) {
      where.technologies = { some: { technologyId: parseInt(technologyId, 10) } };
    }

    // List endpoint always returns a lean projection (detail page uses /api/candidates/[id]).
    const [total, items] = await Promise.all([
      prisma.candidate.count({ where }),
      prisma.candidate.findMany({
        where,
        select: {
          id: true,
          candidateCode: true,
          fullName: true,
          email: true,
          phone: true,
          status: true,
          totalExperience: true,
          relevantExperience: true,
          currentCompany: true,
          currentDesignation: true,
          education: true,
          currentSalary: true,
          expectedSalary: true,
          noticePeriodDays: true,
          currentLocation: true,
          preferredLocation: true,
          applicationSource: true,
          applicationDate: true,
          createdAt: true,
          technologies: {
            select: { technology: { select: { id: true, name: true } } },
          },
          googleDriveUrl: true,
          googleDriveFileId: true,
          resumes: {
            where: { isCurrent: true, deletedAt: null },
            take: 1,
            select: {
              id: true,
              fileName: true,
              filePath: true,
              fileType: true,
              storageType: true,
              googleDriveUrl: true,
            },
          },
          _count: { select: { interviews: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return jsonOk({
      items,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const data = parsed.data;
    const email = data.email.toLowerCase();

    if (data.googleDriveFileId) {
      const driveDup = await prisma.candidate.findFirst({
        where: { deletedAt: null, googleDriveFileId: data.googleDriveFileId },
        select: { id: true, fullName: true },
      });
      if (driveDup) {
        return jsonError(
          `This Google Drive resume was already imported (${driveDup.fullName}).`,
          409
        );
      }
    }

    const dup = await prisma.candidate.findFirst({
      where: {
        deletedAt: null,
        OR: [
          { email },
          ...(data.phone ? [{ phone: data.phone }] : []),
        ],
      },
    });
    if (dup) {
      return jsonError(
        dup.email === email
          ? "A candidate with this email already exists"
          : "A candidate with this phone already exists",
        409
      );
    }

    const candidateCode = await generateCandidateCode();
    const techIds = data.technologyIds || [];
    if (data.primaryTechnologyId && !techIds.includes(data.primaryTechnologyId)) {
      techIds.push(data.primaryTechnologyId);
    }

    const driveUrl = data.googleDriveUrl || null;
    const driveFileId = data.googleDriveFileId || null;

    const candidate = await prisma.candidate.create({
      data: {
        candidateCode,
        fullName: data.fullName,
        email,
        phone: data.phone ?? null,
        primaryTechnologyId: data.primaryTechnologyId ?? null,
        additionalSkills: data.additionalSkills ?? null,
        totalExperience: data.totalExperience ?? null,
        relevantExperience: data.relevantExperience ?? null,
        currentCompany: data.currentCompany ?? null,
        currentDesignation: data.currentDesignation ?? null,
        education: data.education ?? null,
        currentSalary: data.currentSalary ?? null,
        expectedSalary: data.expectedSalary ?? null,
        noticePeriodDays: data.noticePeriodDays ?? null,
        currentLocation: data.currentLocation ?? null,
        preferredLocation: data.preferredLocation ?? null,
        applicationSource: data.applicationSource ?? null,
        hrRemarks: data.hrRemarks ?? null,
        status: data.status ?? "RESUME_RECEIVED",
        googleDriveFileId: driveFileId,
        googleDriveUrl: driveUrl,
        technologies: techIds.length
          ? { create: techIds.map((technologyId) => ({ technologyId })) }
          : undefined,
        resumes:
          driveFileId && driveUrl
            ? {
                create: {
                  fileName: data.googleDriveFileName?.trim() || "Google Drive Resume",
                  filePath: driveUrl,
                  fileType: "application/octet-stream",
                  fileSize: 0,
                  version: 1,
                  isCurrent: true,
                  storageType: "GOOGLE_DRIVE",
                  googleDriveFileId: driveFileId,
                  googleDriveUrl: driveUrl,
                },
              }
            : undefined,
      },
      include: {
        technologies: { include: { technology: true } },
        resumes: { where: { isCurrent: true, deletedAt: null }, take: 1 },
      },
    });

    await createAuditLog({
      userId: user.id,
      action: "CREATE_CANDIDATE",
      entityType: "Candidate",
      entityId: String(candidate.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(candidate, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
