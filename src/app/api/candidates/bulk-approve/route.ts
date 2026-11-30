import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";

const schema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(100),
});

/** Approve multiple PENDING_REVIEW candidates → RESUME_RECEIVED */
export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) {
      return jsonError("Select at least one candidate", 400, parsed.error.flatten());
    }

    const ids = Array.from(new Set(parsed.data.ids));
    const candidates = await prisma.candidate.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, fullName: true, status: true },
    });

    const byId = new Map(candidates.map((c) => [c.id, c]));
    const approved: number[] = [];
    const skipped: Array<{ id: number; reason: string }> = [];

    for (const id of ids) {
      const c = byId.get(id);
      if (!c) {
        skipped.push({ id, reason: "Not found" });
        continue;
      }
      if (c.status !== "PENDING_REVIEW") {
        skipped.push({
          id,
          reason: `Status is ${c.status.replaceAll("_", " ")}, not Pending Review`,
        });
        continue;
      }
      approved.push(id);
    }

    if (approved.length) {
      await prisma.candidate.updateMany({
        where: { id: { in: approved }, status: "PENDING_REVIEW", deletedAt: null },
        data: { status: "RESUME_RECEIVED" },
      });

      await createAuditLog({
        userId: user.id,
        action: "BULK_APPROVE_CANDIDATES",
        entityType: "Candidate",
        entityId: approved.join(","),
        details: {
          approvedCount: approved.length,
          skippedCount: skipped.length,
          ids: approved,
        },
        ipAddress: getClientIp(request),
      });
    }

    if (!approved.length) {
      return jsonError(
        skipped[0]?.reason || "No pending-review candidates to approve",
        400,
        { skipped }
      );
    }

    return jsonOk({
      approvedCount: approved.length,
      skippedCount: skipped.length,
      approved,
      skipped,
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
