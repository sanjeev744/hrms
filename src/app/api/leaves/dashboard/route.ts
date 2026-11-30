import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { getEmployeeLeaveDashboard, getLeaveYearKey } from "@/lib/leave-policy";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const leaveYearKey = searchParams.get("leaveYearKey") || getLeaveYearKey();
    const employeeIdParam = searchParams.get("employeeId");

    let employeeId: number | undefined;

    if (user.role === "EMPLOYEE") {
      if (!user.employeeId) return jsonError("No employee profile", 400);
      employeeId = user.employeeId;
    } else if (employeeIdParam) {
      employeeId = parseInt(employeeIdParam, 10);
    } else if (user.employeeId) {
      employeeId = user.employeeId;
    } else {
      return jsonError("employeeId is required", 400);
    }

    if (!employeeId || Number.isNaN(employeeId)) {
      return jsonError("Invalid employeeId", 400);
    }

    const dashboard = await getEmployeeLeaveDashboard(employeeId, leaveYearKey);
    return jsonOk(dashboard);
  });
}
