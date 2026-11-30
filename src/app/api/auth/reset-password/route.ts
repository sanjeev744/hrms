import { z } from "zod";
import { hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { jsonError, jsonOk } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";

const schema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return jsonError("Invalid token or password (min 8 characters).", 400);
  }

  const user = await prisma.user.findFirst({
    where: {
      passwordResetToken: parsed.data.token,
      passwordResetExp: { gt: new Date() },
      deletedAt: null,
    },
  });

  if (!user) return jsonError("Invalid or expired reset token.", 400);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(parsed.data.newPassword),
      passwordResetToken: null,
      passwordResetExp: null,
      mustChangePassword: false,
    },
  });

  await createAuditLog({
    userId: user.id,
    action: "RESET_PASSWORD",
    entityType: "User",
    entityId: String(user.id),
  });

  return jsonOk({ reset: true });
}
