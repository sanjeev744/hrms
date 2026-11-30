import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { sendMail } from "@/lib/mail";
import { buildJobOpeningEmail } from "@/lib/job-opening-email";

const sendSchema = z.object({
  jobOpeningId: z.number().int().optional(),
  candidateIds: z.array(z.number().int()).min(1),
  customMessage: z.string().max(2000).optional().nullable(),
  // Inline job details when creating/sending without saving first
  job: z
    .object({
      title: z.string().min(2),
      department: z.string().optional().nullable(),
      location: z.string().optional().nullable(),
      employmentType: z.string().optional().nullable(),
      experienceMin: z.number().optional().nullable(),
      experienceMax: z.number().optional().nullable(),
      technologyId: z.number().int().optional().nullable(),
      skills: z.string().optional().nullable(),
      description: z.string().min(10),
      responsibilities: z.string().optional().nullable(),
      requirements: z.string().optional().nullable(),
      benefits: z.string().optional().nullable(),
      salaryRange: z.string().optional().nullable(),
      applyEmail: z.string().optional().nullable(),
      applyUrl: z.string().optional().nullable(),
      saveOpening: z.boolean().optional(),
    })
    .optional(),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const parsed = sendSchema.safeParse(await request.json());
    if (!parsed.success) {
      return jsonError("Invalid send request", 400, parsed.error.flatten());
    }

    const { candidateIds, customMessage } = parsed.data;
    let jobOpeningId = parsed.data.jobOpeningId;
    let jobRecord:
      | (Awaited<ReturnType<typeof prisma.jobOpening.findFirst>> & {
          technology?: { id: number; name: string } | null;
        })
      | null = null;

    if (jobOpeningId) {
      jobRecord = await prisma.jobOpening.findFirst({
        where: { id: jobOpeningId, deletedAt: null },
        include: { technology: { select: { id: true, name: true } } },
      });
      if (!jobRecord) return jsonError("Job opening not found", 404);
    } else if (parsed.data.job) {
      const jobInput = parsed.data.job;
      if (jobInput.saveOpening !== false) {
        jobRecord = await prisma.jobOpening.create({
          data: {
            title: jobInput.title,
            department: jobInput.department || null,
            location: jobInput.location || null,
            employmentType: jobInput.employmentType || "FULL_TIME",
            experienceMin: jobInput.experienceMin ?? null,
            experienceMax: jobInput.experienceMax ?? null,
            technologyId: jobInput.technologyId || null,
            skills: jobInput.skills || null,
            description: jobInput.description,
            responsibilities: jobInput.responsibilities || null,
            requirements: jobInput.requirements || null,
            benefits: jobInput.benefits || null,
            salaryRange: jobInput.salaryRange || null,
            applyEmail: jobInput.applyEmail || null,
            applyUrl: jobInput.applyUrl || null,
            status: "OPEN",
            createdById: user.id,
          },
          include: { technology: { select: { id: true, name: true } } },
        });
        jobOpeningId = jobRecord.id;
      } else {
        jobRecord = {
          id: 0,
          title: jobInput.title,
          department: jobInput.department || null,
          location: jobInput.location || null,
          employmentType: jobInput.employmentType || "FULL_TIME",
          experienceMin: jobInput.experienceMin != null ? new Prisma.Decimal(jobInput.experienceMin) : null,
          experienceMax: jobInput.experienceMax != null ? new Prisma.Decimal(jobInput.experienceMax) : null,
          technologyId: jobInput.technologyId || null,
          skills: jobInput.skills || null,
          description: jobInput.description,
          responsibilities: jobInput.responsibilities || null,
          requirements: jobInput.requirements || null,
          benefits: jobInput.benefits || null,
          salaryRange: jobInput.salaryRange || null,
          applyEmail: jobInput.applyEmail || null,
          applyUrl: jobInput.applyUrl || null,
          status: "OPEN",
          createdById: user.id,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          technology: null,
        };
      }
    } else {
      return jsonError("Provide jobOpeningId or job details", 400);
    }

    const candidates = await prisma.candidate.findMany({
      where: {
        id: { in: candidateIds },
        deletedAt: null,
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        candidateCode: true,
      },
    });

    if (!candidates.length) {
      return jsonError("No valid candidates selected", 400);
    }

    const techName =
      jobRecord && "technology" in jobRecord && jobRecord.technology
        ? jobRecord.technology.name
        : null;

    const results: Array<{
      candidateId: number;
      email: string;
      ok: boolean;
      error?: string;
    }> = [];

    for (const candidate of candidates) {
      try {
        const emailContent = await buildJobOpeningEmail({
          candidateName: candidate.fullName,
          customMessage,
          job: {
            title: jobRecord!.title,
            department: jobRecord!.department,
            location: jobRecord!.location,
            employmentType: jobRecord!.employmentType,
            experienceMin: jobRecord!.experienceMin == null ? null : Number(jobRecord!.experienceMin),
            experienceMax: jobRecord!.experienceMax == null ? null : Number(jobRecord!.experienceMax),
            skills: jobRecord!.skills,
            description: jobRecord!.description,
            responsibilities: jobRecord!.responsibilities,
            requirements: jobRecord!.requirements,
            benefits: jobRecord!.benefits,
            salaryRange: jobRecord!.salaryRange,
            applyEmail: jobRecord!.applyEmail,
            applyUrl: jobRecord!.applyUrl,
            technologyName: techName,
          },
        });

        const sent = await sendMail({
          to: candidate.email,
          subject: emailContent.subject,
          text: emailContent.text,
          html: emailContent.html,
        });

        if (jobOpeningId) {
          await prisma.jobOpeningEmailLog.create({
            data: {
              jobOpeningId,
              candidateId: candidate.id,
              toEmail: candidate.email,
              subject: emailContent.subject,
              status: "SENT",
              messageId: sent.messageId || null,
              sentById: user.id,
            },
          });
        }

        results.push({ candidateId: candidate.id, email: candidate.email, ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to send";
        if (jobOpeningId) {
          await prisma.jobOpeningEmailLog.create({
            data: {
              jobOpeningId,
              candidateId: candidate.id,
              toEmail: candidate.email,
              subject: `Job Opening: ${jobRecord!.title}`,
              status: "FAILED",
              error: message,
              sentById: user.id,
            },
          });
        }
        results.push({
          candidateId: candidate.id,
          email: candidate.email,
          ok: false,
          error: message,
        });
      }
    }

    const sentCount = results.filter((r) => r.ok).length;
    const failedCount = results.length - sentCount;

    await createAuditLog({
      userId: user.id,
      action: "SEND_JOB_OPENING_EMAIL",
      entityType: "JobOpening",
      entityId: jobOpeningId ? String(jobOpeningId) : undefined,
      details: {
        candidateIds,
        sentCount,
        failedCount,
        title: jobRecord!.title,
      },
      ipAddress: getClientIp(request),
    });

    if (sentCount === 0) {
      return jsonError(
        results[0]?.error || "Failed to send job opening emails. Check SMTP settings.",
        400,
        { results }
      );
    }

    return jsonOk({
      ok: true,
      jobOpeningId: jobOpeningId || null,
      sentCount,
      failedCount,
      results,
      message:
        failedCount > 0
          ? `Sent to ${sentCount} candidate(s), ${failedCount} failed`
          : `Job opening emailed to ${sentCount} candidate(s)`,
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
