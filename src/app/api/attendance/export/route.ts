import { withAuth, jsonError } from "@/lib/api";
import { buildMonthlyAttendanceMatrix } from "@/lib/attendance-matrix";
import { buildMonthlyAttendanceMatrixWorkbook } from "@/lib/attendance-matrix-excel";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    if (user.role === "EMPLOYEE") return jsonError("Forbidden", 403);

    const { searchParams } = new URL(request.url);
    const now = new Date();
    const month = Number(searchParams.get("month") || now.getMonth() + 1);
    const year = Number(searchParams.get("year") || now.getFullYear());
    const departmentId = searchParams.get("departmentId");
    const employeeId = searchParams.get("employeeId");

    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return jsonError("Invalid month", 400);
    }
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return jsonError("Invalid year", 400);
    }

    const data = await buildMonthlyAttendanceMatrix({
      year,
      month,
      departmentId: departmentId ? Number(departmentId) : null,
      employeeId: employeeId ? Number(employeeId) : null,
    });

    if (!data.rows.length) {
      return jsonError("No employees found for the selected filters", 404);
    }

    const workbook = await buildMonthlyAttendanceMatrixWorkbook(data);
    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `attendance-matrix-${year}-${String(month).padStart(2, "0")}.xlsx`;

    return new Response(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
