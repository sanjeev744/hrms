import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { createNotification } from "@/lib/notifications";

type Ctx = { params: { id: string } };

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async () => {
    const candidateId = Number(ctx.params.id);
    const items = await prisma.interview.findMany({
      where: { candidateId },
      include: {
        interviewer: { select: { id: true, email: true } },
        feedbacks: true,
      },
      orderBy: { scheduledAt: "desc" },
    });
    return jsonOk(items);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

const schema = z.object({
  interviewerId: z.number().optional().nullable(),
  scheduledAt: z.string(),
  mode: z.string().optional().nullable(),
  location: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async () => {
    const candidateId = Number(ctx.params.id);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Validation failed", 400);

    const interview = await prisma.$transaction(async (tx) => {
      const created = await tx.interview.create({
        data: {
          candidateId,
          interviewerId: parsed.data.interviewerId,
          scheduledAt: new Date(parsed.data.scheduledAt),
          mode: parsed.data.mode,
          location: parsed.data.location,
          notes: parsed.data.notes,
          status: "SCHEDULED",
        },
      });

      await tx.candidate.update({
        where: { id: candidateId },
        data: { status: "INTERVIEW_SCHEDULED" },
      });

      return created;
    });

    if (parsed.data.interviewerId) {
      await createNotification({
        userId: parsed.data.interviewerId,
        title: "Interview scheduled",
        message: `Interview scheduled at ${parsed.data.scheduledAt}`,
        type: "INTERVIEW",
        link: `/recruitment/${candidateId}`,
      });
    }

    return jsonOk(interview, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
