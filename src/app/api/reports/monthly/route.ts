import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { getMonthlyAttendanceSummary } from "@/lib/attendance";
import { buildMonthlyAttendanceExport } from "@/lib/attendance-report";
import { buildMonthlyAttendanceWorkbook } from "@/lib/attendance-excel";
import { fullName } from "@/lib/utils";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    if (user.role === "EMPLOYEE") return jsonError("Forbidden", 403);

    const { searchParams } = new URL(request.url);
    const month = Number(searchParams.get("month") || new Date().getMonth() + 1);
    const year = Number(searchParams.get("year") || new Date().getFullYear());
    const departmentId = searchParams.get("departmentId");
    const employeeId = searchParams.get("employeeId");
    const format = searchParams.get("format") || "json";

    if (format === "excel") {
      const data = await buildMonthlyAttendanceExport({
        year,
        month,
        departmentId: departmentId ? Number(departmentId) : null,
        employeeId: employeeId ? Number(employeeId) : null,
      });
      if (!data.summaries.length) {
        return jsonError("No employees found for the selected filters", 404);
      }
      const workbook = await buildMonthlyAttendanceWorkbook(data);
      const buffer = await workbook.xlsx.writeBuffer();
      return new Response(buffer, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="monthly-report-${year}-${String(month).padStart(2, "0")}.xlsx"`,
        },
      });
    }

    const employees = await prisma.employee.findMany({
      where: {
        deletedAt: null,
        employmentStatus: "ACTIVE",
        ...(employeeId ? { id: Number(employeeId) } : {}),
        ...(departmentId ? { departmentId: Number(departmentId) } : {}),
      },
      include: { department: true, designation: true },
      orderBy: { employeeCode: "asc" },
    });

    const rows = [];
    for (const emp of employees) {
      const summary = await getMonthlyAttendanceSummary(emp.id, year, month);
      rows.push({
        employeeId: emp.employeeCode,
        employeeName: fullName(emp.firstName, emp.lastName),
        department: emp.department?.name || "—",
        designation: emp.designation?.name || "—",
        month,
        year,
        ...summary,
      });
    }

    if (format === "pdf") {
      const doc = new jsPDF({ orientation: "landscape" });
      doc.setFontSize(14);
      doc.text(`Monthly Employee Report — ${month}/${year}`, 14, 16);
      autoTable(doc, {
        startY: 22,
        head: [[
          "ID", "Name", "Dept", "Present", "Absent", "Half", "Paid", "Unpaid", "Late", "Hours", "%",
        ]],
        body: rows.map((r) => [
          r.employeeId,
          r.employeeName,
          r.department,
          r.presentDays,
          r.absentDays,
          r.halfDays,
          r.paidLeaves,
          r.unpaidLeaves,
          r.lateArrivals,
          r.totalWorkingHours,
          r.attendancePercentage,
        ]),
        styles: { fontSize: 8 },
      });
      const buffer = Buffer.from(doc.output("arraybuffer"));
      return new Response(buffer, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="monthly-report-${year}-${month}.pdf"`,
        },
      });
    }

    return jsonOk({ rows, month, year });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
