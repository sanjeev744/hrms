import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { notifyRoleUsers } from "@/lib/notifications";

const createSchema = z.object({
  title: z.string().min(1),
  content: z.string().min(1),
  isActive: z.boolean().optional(),
  expiresAt: z.string().optional().nullable(),
});

export async function GET(request: Request) {
  return withAuth(async () => {
    const { searchParams } = new URL(request.url);
    const all = searchParams.get("all") === "true";

    const items = await prisma.companyAnnouncement.findMany({
      where: all
        ? {}
        : {
            isActive: true,
            OR: [{ expiresAt: null }, { expiresAt: { gte: new Date() } }],
          },
      include: {
        author: {
          select: {
            id: true,
            email: true,
            employee: { select: { firstName: true, lastName: true } },
          },
        },
      },
      orderBy: { publishedAt: "desc" },
    });

    return jsonOk(items);
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const announcement = await prisma.companyAnnouncement.create({
      data: {
        title: parsed.data.title,
        content: parsed.data.content,
        authorId: user.id,
        isActive: parsed.data.isActive ?? true,
        expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
      },
      include: {
        author: {
          select: {
            id: true,
            email: true,
            employee: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    await notifyRoleUsers(["SUPER_ADMIN", "HR_MANAGER", "EMPLOYEE"], {
      title: "New announcement",
      message: announcement.title,
      type: "ANNOUNCEMENT",
      link: "/announcements",
    });

    await createAuditLog({
      userId: user.id,
      action: "CREATE_ANNOUNCEMENT",
      entityType: "CompanyAnnouncement",
      entityId: String(announcement.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(announcement, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
