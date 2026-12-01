import { z } from "zod";
import { getDay } from "date-fns";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { parseDateInput, toDateKey, toDateOnly } from "@/lib/utils";

const overrideSchema = z.object({
  employeeId: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  isWorking: z.boolean(),
  reason: z.string().max(255).optional().nullable(),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (user.role === "EMPLOYEE") return jsonError("Forbidden", 403);

    const body = await request.json();
    const parsed = overrideSchema.safeParse(body);
    if (!parsed.success) return jsonError("Invalid input", 400, parsed.error.flatten());

    const date = parseDateInput(parsed.data.date);
    // Verify Saturday in local/UTC date-only terms
    const local = new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    if (getDay(local) !== 6) {
      return jsonError("Overrides can only be set on Saturdays", 400);
    }

    const emp = await prisma.employee.findFirst({
      where: { id: parsed.data.employeeId, deletedAt: null, employmentStatus: "ACTIVE" },
    });
    if (!emp) return jsonError("Employee not found", 404);

    const row = await prisma.saturdayDayOverride.upsert({
      where: {
        employeeId_date: {
          employeeId: parsed.data.employeeId,
          date: toDateOnly(date),
        },
      },
      create: {
        employeeId: parsed.data.employeeId,
        date: toDateOnly(date),
        isWorking: parsed.data.isWorking,
        reason: parsed.data.reason || null,
        createdById: user.id,
      },
      update: {
        isWorking: parsed.data.isWorking,
        reason: parsed.data.reason || null,
        createdById: user.id,
      },
    });

    return jsonOk({
      id: row.id,
      employeeId: row.employeeId,
      date: toDateKey(row.date),
      isWorking: row.isWorking,
      reason: row.reason,
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function DELETE(request: Request) {
  return withAuth(async ({ user }) => {
    if (user.role === "EMPLOYEE") return jsonError("Forbidden", 403);

    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get("id"));
    const employeeId = searchParams.get("employeeId");
    const date = searchParams.get("date");

    if (id) {
      await prisma.saturdayDayOverride.delete({ where: { id } }).catch(() => null);
      return jsonOk({ deleted: true });
    }

    if (employeeId && date) {
      await prisma.saturdayDayOverride
        .delete({
          where: {
            employeeId_date: {
              employeeId: Number(employeeId),
              date: toDateOnly(parseDateInput(date)),
            },
          },
        })
        .catch(() => null);
      return jsonOk({ deleted: true });
    }

    return jsonError("Provide id or employeeId+date", 400);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
