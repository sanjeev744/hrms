import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { sendCelebrationWish } from "@/lib/celebrations";

const schema = z.object({
  toEmployeeId: z.number().int().positive(),
  message: z.string().min(3).max(1000),
  wishType: z.enum(["BIRTHDAY", "ANNIVERSARY"]).default("BIRTHDAY"),
});

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const employeeId = Number(new URL(request.url).searchParams.get("employeeId") || 0);
    const year = Number(new URL(request.url).searchParams.get("year") || new Date().getFullYear());
    if (!employeeId) return jsonError("employeeId required", 400);

    const items = await prisma.birthdayWish.findMany({
      where: { toEmployeeId: employeeId, eventYear: year },
      include: {
        fromUser: {
          include: {
            employee: { select: { firstName: true, lastName: true, profileImage: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const mine = user.id
      ? await prisma.birthdayWish.findFirst({
          where: {
            fromUserId: user.id,
            toEmployeeId: employeeId,
            wishType: "BIRTHDAY",
            eventYear: year,
          },
        })
      : null;

    return jsonOk({ items, alreadySent: Boolean(mine) });
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const body = schema.parse(await request.json());
    try {
      const wish = await sendCelebrationWish({
        fromUserId: user.id,
        toEmployeeId: body.toEmployeeId,
        message: body.message,
        wishType: body.wishType,
      });
      return jsonOk(wish, 201);
    } catch (err) {
      return jsonError(err instanceof Error ? err.message : "Failed to send wishes", 400);
    }
  });
}
