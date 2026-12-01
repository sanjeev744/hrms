import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { fullName, parseDateInput, toDateKey, toDateOnly } from "@/lib/utils";
import {
  SATURDAY_ROTATION_ANCHOR,
  buildGroupSaturdayMonthPreview,
  groupLabel,
  isGroupWorkingOnSaturday,
  loadSaturdayScheduleContext,
  resolveEmployeeWeeklyOff,
} from "@/lib/saturday-schedule";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const view = searchParams.get("view") || "assignments";
    const now = new Date();
    const month = Number(searchParams.get("month") || now.getMonth() + 1);
    const year = Number(searchParams.get("year") || now.getFullYear());
    const employeeId = searchParams.get("employeeId");

    if (view === "preview") {
      return jsonOk({
        anchor: SATURDAY_ROTATION_ANCHOR,
        month,
        year,
        saturdays: buildGroupSaturdayMonthPreview(year, month),
      });
    }

    if (view === "calendar") {
      // Employee calendar: month days with personal Saturday status
      const targetId =
        user.role === "EMPLOYEE"
          ? user.employeeId
          : employeeId
            ? Number(employeeId)
            : user.employeeId;
      if (!targetId) return jsonError("Employee not found", 404);

      const start = new Date(year, month - 1, 1);
      const end = new Date(year, month, 0);
      const [ctx, holidays, emp] = await Promise.all([
        loadSaturdayScheduleContext([targetId], start, end),
        prisma.holiday.findMany({
          where: { date: { gte: toDateOnly(start), lte: toDateOnly(end) } },
        }),
        prisma.employee.findUnique({
          where: { id: targetId },
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            saturdayAssignment: true,
          },
        }),
      ]);
      if (!emp) return jsonError("Employee not found", 404);

      const holidayMap = new Map(holidays.map((h) => [toDateKey(h.date), h.name]));
      const days = [];
      for (let d = 1; d <= end.getDate(); d++) {
        const date = new Date(year, month - 1, d);
        const key = toDateKey(date);
        const weekly = resolveEmployeeWeeklyOff(date, targetId, ctx);
        const holidayName = holidayMap.get(key);
        days.push({
          date: key,
          dayOfWeek: date.getDay(),
          isPublicHoliday: !!holidayName,
          holidayName: holidayName || null,
          isWeeklyOff: weekly.isWeeklyOff,
          isSaturday: weekly.isSaturday,
          isSunday: weekly.isSunday,
          group: weekly.group,
          overridden: weekly.overridden,
          rotationWorking: weekly.rotationWorking,
          status: holidayName
            ? "PH"
            : weekly.isSunday
              ? "SUNDAY"
              : weekly.isWeeklyOff
                ? "HOLIDAY"
                : "WORKING",
        });
      }

      return jsonOk({
        anchor: SATURDAY_ROTATION_ANCHOR,
        month,
        year,
        employee: {
          id: emp.id,
          employeeCode: emp.employeeCode,
          name: fullName(emp.firstName, emp.lastName),
          group: emp.saturdayAssignment?.group || null,
          groupLabel: groupLabel(emp.saturdayAssignment?.group),
        },
        days,
        saturdays: buildGroupSaturdayMonthPreview(year, month),
      });
    }

    // Default: assignments list (HR)
    if (user.role === "EMPLOYEE") return jsonError("Forbidden", 403);

    const departmentId = searchParams.get("departmentId");
    const group = searchParams.get("group"); // GROUP_A | GROUP_B | UNASSIGNED

    const employees = await prisma.employee.findMany({
      where: {
        deletedAt: null,
        employmentStatus: "ACTIVE",
        ...(departmentId ? { departmentId: Number(departmentId) } : {}),
        ...(group === "GROUP_A" || group === "GROUP_B"
          ? { saturdayAssignment: { group } }
          : group === "UNASSIGNED"
            ? { saturdayAssignment: null }
            : {}),
      },
      include: {
        department: { select: { id: true, name: true } },
        saturdayAssignment: true,
      },
      orderBy: { employeeCode: "asc" },
    });

    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 0);
    const ctx = await loadSaturdayScheduleContext(
      employees.map((e) => e.id),
      start,
      end
    );

    const saturdays = buildGroupSaturdayMonthPreview(year, month);
    const overrides = await prisma.saturdayDayOverride.findMany({
      where: {
        date: { gte: toDateOnly(start), lte: toDateOnly(end) },
        employeeId: { in: employees.map((e) => e.id) },
      },
      include: {
        employee: {
          select: { id: true, employeeCode: true, firstName: true, lastName: true },
        },
      },
      orderBy: [{ date: "asc" }, { employeeId: "asc" }],
    });

    return jsonOk({
      anchor: SATURDAY_ROTATION_ANCHOR,
      month,
      year,
      saturdays,
      assignments: employees.map((e) => ({
        employeeId: e.id,
        employeeCode: e.employeeCode,
        name: fullName(e.firstName, e.lastName),
        department: e.department?.name || "—",
        group: e.saturdayAssignment?.group || null,
        groupLabel: groupLabel(e.saturdayAssignment?.group),
        notes: e.saturdayAssignment?.notes || null,
        effectiveFrom: e.saturdayAssignment
          ? toDateKey(e.saturdayAssignment.effectiveFrom)
          : null,
        nextSaturdays: saturdays.slice(0, 4).map((s) => {
          const g = e.saturdayAssignment?.group;
          const working = g
            ? isGroupWorkingOnSaturday(g, parseDateInput(s.date))
            : !resolveEmployeeWeeklyOff(parseDateInput(s.date), e.id, ctx).isWeeklyOff;
          const ov = ctx.overrides.get(`${e.id}:${s.date}`);
          return {
            date: s.date,
            status: ov !== undefined ? (ov ? "WORKING" : "HOLIDAY") : working ? "WORKING" : "HOLIDAY",
            overridden: ov !== undefined,
          };
        }),
      })),
      overrides: overrides.map((o) => ({
        id: o.id,
        employeeId: o.employeeId,
        employeeCode: o.employee.employeeCode,
        name: fullName(o.employee.firstName, o.employee.lastName),
        date: toDateKey(o.date),
        isWorking: o.isWorking,
        reason: o.reason,
      })),
      counts: {
        groupA: employees.filter((e) => e.saturdayAssignment?.group === "GROUP_A").length,
        groupB: employees.filter((e) => e.saturdayAssignment?.group === "GROUP_B").length,
        unassigned: employees.filter((e) => !e.saturdayAssignment).length,
      },
    });
  });
}

const assignSchema = z.object({
  employeeIds: z.array(z.number().int().positive()).min(1),
  group: z.enum(["GROUP_A", "GROUP_B", "UNASSIGNED"]),
  notes: z.string().max(255).optional().nullable(),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (user.role === "EMPLOYEE") return jsonError("Forbidden", 403);

    const body = await request.json();
    const parsed = assignSchema.safeParse(body);
    if (!parsed.success) return jsonError("Invalid input", 400, parsed.error.flatten());

    const { employeeIds, group, notes } = parsed.data;
    const effectiveFrom = parseDateInput(SATURDAY_ROTATION_ANCHOR);

    if (group === "UNASSIGNED") {
      await prisma.employeeSaturdayAssignment.deleteMany({
        where: { employeeId: { in: employeeIds } },
      });
      return jsonOk({ updated: employeeIds.length, group: null });
    }

    await prisma.$transaction(
      employeeIds.map((employeeId) =>
        prisma.employeeSaturdayAssignment.upsert({
          where: { employeeId },
          create: {
            employeeId,
            group,
            effectiveFrom,
            notes: notes || null,
            assignedById: user.id,
          },
          update: {
            group,
            notes: notes || null,
            assignedById: user.id,
          },
        })
      )
    );

    return jsonOk({ updated: employeeIds.length, group });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
