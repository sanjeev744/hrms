import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";

type Ctx = { params: { id: string } };

const schema = z.object({
  rating: z.number().min(1).max(5).optional().nullable(),
  feedback: z.string().min(1),
  recommendation: z.enum(["SELECTED", "REJECTED", "HOLD"]).optional().nullable(),
});

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const interviewId = Number(ctx.params.id);
    const interview = await prisma.interview.findUnique({
      where: { id: interviewId },
    });
    if (!interview) return jsonError("Interview not found", 404);

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Validation failed", 400);

    const feedback = await prisma.$transaction(async (tx) => {
      const created = await tx.interviewFeedback.create({
        data: {
          interviewId,
          reviewerId: user.id,
          rating: parsed.data.rating,
          feedback: parsed.data.feedback,
          recommendation: parsed.data.recommendation,
        },
      });

      await tx.interview.update({
        where: { id: interviewId },
        data: { status: "COMPLETED" },
      });

      if (parsed.data.recommendation === "SELECTED") {
        await tx.candidate.update({
          where: { id: interview.candidateId },
          data: { status: "SELECTED" },
        });
      } else if (parsed.data.recommendation === "REJECTED") {
        await tx.candidate.update({
          where: { id: interview.candidateId },
          data: { status: "REJECTED" },
        });
      } else {
        await tx.candidate.update({
          where: { id: interview.candidateId },
          data: { status: "INTERVIEW_COMPLETED" },
        });
      }

      return created;
    });

    return jsonOk(feedback, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
