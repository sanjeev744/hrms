import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { getMonthlyAttendanceSummary } from "@/lib/attendance";
import { canManageEmployees } from "@/lib/permissions";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const month = Number(searchParams.get("month") || new Date().getMonth() + 1);
    const year = Number(searchParams.get("year") || new Date().getFullYear());
    const departmentId = searchParams.get("departmentId");
    let employeeId = searchParams.get("employeeId")
      ? Number(searchParams.get("employeeId"))
      : undefined;

    if (user.role === "EMPLOYEE") {
      employeeId = user.employeeId ?? undefined;
      if (!employeeId) return jsonError("No employee profile", 400);
      const summary = await getMonthlyAttendanceSummary(employeeId, year, month);
      return jsonOk({ items: [{ employeeId, summary }] });
    }

    if (!canManageEmployees(user)) return jsonError("Forbidden", 403);

    const employees = await prisma.employee.findMany({
      where: {
        deletedAt: null,
        employmentStatus: "ACTIVE",
        ...(employeeId ? { id: employeeId } : {}),
        ...(departmentId ? { departmentId: Number(departmentId) } : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        department: { select: { name: true } },
        designation: { select: { name: true } },
      },
      orderBy: { employeeCode: "asc" },
    });

    const items = [];
    for (const emp of employees) {
      const summary = await getMonthlyAttendanceSummary(emp.id, year, month);
      items.push({ employee: emp, summary });
    }

    return jsonOk({ items, month, year });
  });
}
