import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

export async function createNotification(params: {
  userId: number;
  title: string;
  message: string;
  type: string;
  link?: string;
  relatedEmployeeId?: number;
  eventDate?: Date;
  scheduleKey?: string;
  meta?: Record<string, unknown>;
}) {
  return prisma.notification.create({
    data: {
      userId: params.userId,
      title: params.title,
      message: params.message,
      type: params.type,
      link: params.link,
      relatedEmployeeId: params.relatedEmployeeId,
      eventDate: params.eventDate,
      scheduleKey: params.scheduleKey,
      meta: params.meta as Prisma.InputJsonValue | undefined,
    },
  });
}

export async function notifyRoleUsers(
  roles: Array<"SUPER_ADMIN" | "HR_MANAGER" | "EMPLOYEE">,
  payload: { title: string; message: string; type: string; link?: string }
) {
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      role: { name: { in: roles } },
    },
    select: { id: true },
  });

  if (!users.length) return;

  await prisma.notification.createMany({
    data: users.map((u) => ({
      userId: u.id,
      title: payload.title,
      message: payload.message,
      type: payload.type,
      link: payload.link,
    })),
  });
}
