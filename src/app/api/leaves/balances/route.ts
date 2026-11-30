import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import {
  ensureEmployeeLeaveAllocations,
  getLeaveYearKey,
  getLeaveYearStartYear,
} from "@/lib/leave-policy";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const leaveYearKeyParam = searchParams.get("leaveYearKey");
    const yearParam = searchParams.get("year");
    const employeeIdParam = searchParams.get("employeeId");

    const leaveYearKey =
      leaveYearKeyParam ||
      (yearParam
        ? `${parseInt(yearParam, 10)}-${parseInt(yearParam, 10) + 1}`
        : getLeaveYearKey());
    const year = yearParam
      ? parseInt(yearParam, 10)
      : getLeaveYearStartYear(leaveYearKey);

    let employeeId: number | undefined;

    if (user.role === "EMPLOYEE") {
      if (!user.employeeId) return jsonError("No employee profile", 400);
      employeeId = user.employeeId;
    } else if (employeeIdParam) {
      employeeId = parseInt(employeeIdParam, 10);
    }

    if (employeeId) {
      await ensureEmployeeLeaveAllocations(employeeId, leaveYearKey);
    }

    const where = {
      year,
      ...(employeeId ? { employeeId } : {}),
    };

    const balances = await prisma.leaveBalance.findMany({
      where,
      include: {
        leaveType: true,
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
          },
        },
      },
      orderBy: [{ employeeId: "asc" }, { leaveTypeId: "asc" }],
    });

    const withAvailable = balances.map((b) => ({
      ...b,
      leaveYearKey: b.leaveYearKey || leaveYearKey,
      available:
        Number(b.allocated) + Number(b.carriedForward) - Number(b.used) - Number(b.pending),
    }));

    return jsonOk(withAvailable);
  });
}
