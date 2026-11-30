import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import { parseDateInput } from "@/lib/utils";

const createSchema = z.object({
  name: z.string().min(1),
  date: z.string(),
  description: z.string().optional().nullable(),
  isOptional: z.boolean().optional(),
});

const updateSchema = createSchema.partial().extend({
  id: z.number().int(),
});

export async function GET(request: Request) {
  return withAuth(async () => {
    const { searchParams } = new URL(request.url);
    const year = searchParams.get("year");

    const where = year
      ? {
          date: {
            gte: parseDateInput(`${year}-01-01`),
            lte: parseDateInput(`${year}-12-31`),
          },
        }
      : {};

    const items = await prisma.holiday.findMany({
      where,
      orderBy: { date: "asc" },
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

    const date = parseDateInput(parsed.data.date);
    const existing = await prisma.holiday.findUnique({ where: { date } });
    if (existing) return jsonError("A holiday already exists on this date", 409);

    const holiday = await prisma.holiday.create({
      data: {
        name: parsed.data.name,
        date,
        description: parsed.data.description ?? null,
        isOptional: parsed.data.isOptional ?? false,
      },
    });

    await createAuditLog({
      userId: user.id,
      action: "CREATE_HOLIDAY",
      entityType: "Holiday",
      entityId: String(holiday.id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(holiday, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function PUT(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    const { id, date, ...rest } = parsed.data;
    const existing = await prisma.holiday.findUnique({ where: { id } });
    if (!existing) return jsonError("Holiday not found", 404);

    const holiday = await prisma.holiday.update({
      where: { id },
      data: {
        ...rest,
        ...(date ? { date: parseDateInput(date) } : {}),
      },
    });

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_HOLIDAY",
      entityType: "Holiday",
      entityId: String(id),
      ipAddress: getClientIp(request),
    });

    return jsonOk(holiday);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function DELETE(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const id = parseInt(searchParams.get("id") || "", 10);
    if (Number.isNaN(id)) return jsonError("id is required", 400);

    const existing = await prisma.holiday.findUnique({ where: { id } });
    if (!existing) return jsonError("Holiday not found", 404);

    await prisma.holiday.delete({ where: { id } });

    await createAuditLog({
      userId: user.id,
      action: "DELETE_HOLIDAY",
      entityType: "Holiday",
      entityId: String(id),
      ipAddress: getClientIp(request),
    });

    return jsonOk({ message: "Holiday deleted" });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
