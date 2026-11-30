import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { getMonthlyAttendanceSummary } from "@/lib/attendance";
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

    const employees = await prisma.employee.findMany({
      where: {
        deletedAt: null,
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

    if (format === "excel") {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet("Monthly Report");
      sheet.columns = [
        { header: "Employee ID", key: "employeeId", width: 14 },
        { header: "Name", key: "employeeName", width: 22 },
        { header: "Department", key: "department", width: 18 },
        { header: "Designation", key: "designation", width: 18 },
        { header: "Working Days", key: "totalWorkingDays", width: 14 },
        { header: "Present", key: "presentDays", width: 10 },
        { header: "Absent", key: "absentDays", width: 10 },
        { header: "Half Days", key: "halfDays", width: 10 },
        { header: "Paid Leaves", key: "paidLeaves", width: 12 },
        { header: "Unpaid Leaves", key: "unpaidLeaves", width: 12 },
        { header: "Holidays", key: "holidays", width: 10 },
        { header: "Late", key: "lateArrivals", width: 10 },
        { header: "Hours", key: "totalWorkingHours", width: 10 },
        { header: "Attendance %", key: "attendancePercentage", width: 14 },
      ];
      rows.forEach((r) => sheet.addRow(r));
      const buffer = await workbook.xlsx.writeBuffer();
      return new Response(buffer, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="monthly-report-${year}-${month}.xlsx"`,
        },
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
