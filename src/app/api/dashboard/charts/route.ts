import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk } from "@/lib/api";
import { startOfMonth, endOfMonth, subMonths, format } from "date-fns";
import { toDateOnly } from "@/lib/utils";

export async function GET() {
  return withAuth(async ({ user }) => {
    if (user.role === "EMPLOYEE") {
      return jsonOk({
        attendanceTrend: [],
        leaveBreakdown: [],
        departmentDistribution: [],
        recruitmentPipeline: [],
      });
    }

    const months = Array.from({ length: 6 }, (_, i) => subMonths(new Date(), 5 - i));
    const rangeStart = toDateOnly(startOfMonth(months[0]));
    const rangeEnd = toDateOnly(endOfMonth(months[months.length - 1]));

    const [attendanceRows, leaveGrouped, departments, candidateGrouped] = await Promise.all([
      prisma.$queryRaw<Array<{ ym: string; c: bigint }>>`
        SELECT DATE_FORMAT(date, '%Y-%m') AS ym, COUNT(*) AS c
        FROM attendance
        WHERE date >= ${rangeStart}
          AND date <= ${rangeEnd}
          AND status IN ('PRESENT', 'LATE', 'HALF_DAY')
        GROUP BY DATE_FORMAT(date, '%Y-%m')
      `,
      prisma.leaveRequest.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      prisma.department.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          name: true,
          _count: {
            select: { employees: { where: { deletedAt: null, employmentStatus: "ACTIVE" } } },
          },
        },
      }),
      prisma.candidate.groupBy({
        by: ["status"],
        where: { deletedAt: null },
        _count: { _all: true },
      }),
    ]);

    const attendanceByMonth = new Map(
      attendanceRows.map((r) => [r.ym, Number(r.c)])
    );

    const attendanceTrend = months.map((monthDate) => {
      const ym = format(monthDate, "yyyy-MM");
      const present = attendanceByMonth.get(ym) || 0;
      const label = format(monthDate, "MMM yyyy");
      return { label, name: label, value: present, count: present };
    });

    const leaveBreakdown = leaveGrouped.map((l) => ({
      label: l.status,
      name: l.status,
      value: l._count._all,
      count: l._count._all,
    }));

    const departmentDistribution = departments.map((d) => ({
      name: d.name,
      label: d.name,
      value: d._count.employees,
      count: d._count.employees,
    }));

    const recruitmentPipeline = candidateGrouped.map((c) => ({
      status: c.status,
      label: c.status,
      name: c.status,
      value: c._count._all,
      count: c._count._all,
    }));

    return jsonOk({
      attendanceTrend,
      leaveBreakdown,
      departmentDistribution,
      departmentHeadcount: departmentDistribution,
      recruitmentPipeline,
    });
  });
}
