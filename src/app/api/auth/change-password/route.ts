import { z } from "zod";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { jsonError, jsonOk } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";

const schema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});

export async function POST(request: Request) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.user) {
    return jsonError("Unauthorized", 401);
  }

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return jsonError("Password must be at least 8 characters.", 400);
  }

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user) return jsonError("User not found", 404);

  const valid = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
  if (!valid) return jsonError("Current password is incorrect.", 400);

  const passwordHash = await hashPassword(parsed.data.newPassword);
  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash,
      mustChangePassword: false,
      passwordResetToken: null,
      passwordResetExp: null,
    },
  });

  session.user.mustChangePassword = false;
  await session.save();

  await createAuditLog({
    userId: user.id,
    action: "CHANGE_PASSWORD",
    entityType: "User",
    entityId: String(user.id),
  });

  return jsonOk({ changed: true });
}
