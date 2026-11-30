import { randomBytes } from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { jsonError, jsonOk } from "@/lib/api";

const schema = z.object({
  email: z.string().email(),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return jsonError("Valid email is required.", 400);

  const email = parsed.data.email.trim().toLowerCase();
  const user = await prisma.user.findFirst({
    where: { email, deletedAt: null, isActive: true },
  });

  // Always return success to avoid email enumeration
  if (!user) {
    return jsonOk({
      message: "If the account exists, a reset token has been generated.",
    });
  }

  const token = randomBytes(32).toString("hex");
  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordResetToken: token,
      passwordResetExp: new Date(Date.now() + 60 * 60 * 1000),
    },
  });

  const payload: { message: string; resetToken?: string } = {
    message: "If the account exists, a reset token has been generated.",
  };

  // Local development helper only — never expose tokens in production
  if (process.env.NODE_ENV !== "production") {
    payload.resetToken = token;
    payload.message =
      "Password reset token generated (shown only in development). Use it on the reset password page.";
  }

  return jsonOk(payload);
}
