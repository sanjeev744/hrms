import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { runCelebrationScheduler } from "@/lib/celebrations";

const patchSchema = z.object({
  id: z.number().int().optional(),
  markAll: z.boolean().optional(),
  isRead: z.boolean().optional(),
});

const TYPE_GROUPS: Record<string, string[]> = {
  BIRTHDAY: ["BIRTHDAY", "BIRTHDAY_WISH"],
  ANNIVERSARY: ["ANNIVERSARY", "ANNIVERSARY_WISH"],
  LEAVE: ["LEAVE", "LEAVE_REQUEST", "LEAVE_APPROVED", "LEAVE_REJECTED"],
  PAYROLL: ["PAYROLL", "PAYSLIP", "SALARY"],
  ANNOUNCEMENT: ["ANNOUNCEMENT", "COMPANY"],
  ATTENDANCE: ["ATTENDANCE"],
  RECRUITMENT: ["INTERVIEW", "RECRUITMENT", "CANDIDATE"],
};

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    await runCelebrationScheduler(false).catch(() => undefined);

    const { searchParams } = new URL(request.url);
    const unreadOnly = searchParams.get("unread") === "true";
    const type = (searchParams.get("type") || "").trim().toUpperCase();
    const q = (searchParams.get("q") || "").trim();
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get("pageSize") || "20", 10)));

    const typeFilter = type
      ? TYPE_GROUPS[type]
        ? { type: { in: TYPE_GROUPS[type] } }
        : { type: { contains: type } }
      : {};

    const where: Prisma.NotificationWhereInput = {
      userId: user.id,
      ...(unreadOnly ? { isRead: false } : {}),
      ...typeFilter,
      ...(q
        ? {
            OR: [
              { title: { contains: q } },
              { message: { contains: q } },
              { type: { contains: q } },
            ],
          }
        : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}),
              ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    const [total, unreadCount, items] = await Promise.all([
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { userId: user.id, isRead: false } }),
      prisma.notification.findMany({
        where,
        include: {
          relatedEmployee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              employeeCode: true,
              profileImage: true,
              department: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return jsonOk({
      items,
      unreadCount,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    });
  });
}

export async function PATCH(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    if (parsed.data.markAll) {
      await prisma.notification.updateMany({
        where: { userId: user.id, isRead: false },
        data: { isRead: true, readAt: new Date() },
      });
      return jsonOk({ message: "All notifications marked as read" });
    }

    if (!parsed.data.id) {
      return jsonError("id or markAll is required", 400);
    }

    const notification = await prisma.notification.findFirst({
      where: { id: parsed.data.id, userId: user.id },
    });
    if (!notification) return jsonError("Notification not found", 404);

    const updated = await prisma.notification.update({
      where: { id: notification.id },
      data: {
        isRead: parsed.data.isRead ?? true,
        readAt: (parsed.data.isRead ?? true) ? new Date() : null,
      },
    });

    return jsonOk(updated);
  });
}
