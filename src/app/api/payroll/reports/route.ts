import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { fullName } from "@/lib/utils";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    if (user.role === "EMPLOYEE") return jsonError("Forbidden", 403);

    const { searchParams } = new URL(request.url);
    const year = Number(searchParams.get("year") || new Date().getFullYear());
    const month = Number(searchParams.get("month") || new Date().getMonth() + 1);
    const type = searchParams.get("type") || "register";
    const format = searchParams.get("format") || "json";
    const departmentId = searchParams.get("departmentId");
    const employeeId = searchParams.get("employeeId");

    if (type === "history" && employeeId) {
      const history = await prisma.payroll.findMany({
        where: { employeeId: Number(employeeId) },
        include: {
          employee: {
            select: { employeeCode: true, firstName: true, lastName: true },
          },
        },
        orderBy: [{ year: "desc" }, { month: "desc" }],
      });
      return jsonOk({ rows: history, type });
    }

    const payrolls = await prisma.payroll.findMany({
      where: {
        year,
        month,
        ...(employeeId ? { employeeId: Number(employeeId) } : {}),
        ...(departmentId ? { employee: { departmentId: Number(departmentId) } } : {}),
      },
      include: {
        employee: {
          select: {
            employeeCode: true,
            firstName: true,
            lastName: true,
            department: { select: { name: true } },
            designation: { select: { name: true } },
          },
        },
        deductions: true,
        earnings: true,
      },
      orderBy: { employeeId: "asc" },
    });

    let rows: Record<string, unknown>[] = [];

    if (type === "register" || type === "cost") {
      rows = payrolls.map((p) => ({
        employeeId: p.employee.employeeCode,
        name: fullName(p.employee.firstName, p.employee.lastName),
        department: p.employee.department?.name || "—",
        designation: p.employee.designation?.name || "—",
        gross: Number(p.grossSalary),
        attendanceDeductions: Number(p.attendanceDeductions),
        otherDeductions: Number(p.otherDeductions),
        bonuses: Number(p.totalEarnings) - Number(p.grossSalary),
        net: Number(p.netSalary),
        status: p.status,
        paymentStatus: p.paymentStatus,
      }));
    } else if (type === "department") {
      const map = new Map<string, { department: string; employees: number; gross: number; net: number }>();
      for (const p of payrolls) {
        const dept = p.employee.department?.name || "Unassigned";
        const cur = map.get(dept) || { department: dept, employees: 0, gross: 0, net: 0 };
        cur.employees += 1;
        cur.gross += Number(p.grossSalary);
        cur.net += Number(p.netSalary);
        map.set(dept, cur);
      }
      rows = Array.from(map.values());
    } else if (type === "attendance_deductions") {
      rows = payrolls.map((p) => ({
        employeeId: p.employee.employeeCode,
        name: fullName(p.employee.firstName, p.employee.lastName),
        unpaidLeaveDays: Number(p.unpaidLeaveDays),
        absentDays: Number(p.absentDays),
        halfDays: Number(p.halfDays),
        lateArrivals: p.lateArrivals,
        attendanceDeductions: Number(p.attendanceDeductions),
      }));
    } else if (type === "unpaid_leave") {
      rows = payrolls
        .filter((p) => Number(p.unpaidLeaveDays) > 0)
        .map((p) => ({
          employeeId: p.employee.employeeCode,
          name: fullName(p.employee.firstName, p.employee.lastName),
          unpaidLeaveDays: Number(p.unpaidLeaveDays),
          amount: Number(
            p.deductions
              .filter((d) => d.category === "UNPAID_LEAVE")
              .reduce((s, d) => s + Number(d.amount), 0)
          ),
        }));
    } else if (type === "bonuses") {
      rows = payrolls.flatMap((p) =>
        p.earnings
          .filter((e) => !["BASIC", "HRA", "ALLOWANCE"].includes(e.category))
          .map((e) => ({
            employeeId: p.employee.employeeCode,
            name: fullName(p.employee.firstName, p.employee.lastName),
            category: e.category,
            label: e.label,
            amount: Number(e.amount),
          }))
      );
    } else if (type === "pending") {
      rows = payrolls
        .filter((p) => p.paymentStatus !== "PAID")
        .map((p) => ({
          employeeId: p.employee.employeeCode,
          name: fullName(p.employee.firstName, p.employee.lastName),
          net: Number(p.netSalary),
          status: p.status,
          paymentStatus: p.paymentStatus,
        }));
    } else {
      rows = payrolls as unknown as Record<string, unknown>[];
    }

    const totalNet = payrolls.reduce((s, p) => s + Number(p.netSalary), 0);
    const totalGross = payrolls.reduce((s, p) => s + Number(p.grossSalary), 0);

    if (format === "excel") {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet("Payroll Report");
      if (rows.length) {
        sheet.columns = Object.keys(rows[0]).map((k) => ({ header: k, key: k, width: 18 }));
        rows.forEach((r) => sheet.addRow(r));
      }
      const buffer = await workbook.xlsx.writeBuffer();
      return new Response(buffer, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="payroll-${type}-${year}-${month}.xlsx"`,
        },
      });
    }

    if (format === "pdf") {
      const doc = new jsPDF({ orientation: "landscape" });
      doc.setFontSize(13);
      doc.text(`Payroll ${type} — ${month}/${year}`, 14, 16);
      const keys = rows.length ? Object.keys(rows[0]) : [];
      autoTable(doc, {
        startY: 22,
        head: [keys],
        body: rows.map((r) => keys.map((k) => String(r[k] ?? ""))),
        styles: { fontSize: 8 },
      });
      const buffer = Buffer.from(doc.output("arraybuffer"));
      return new Response(buffer, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="payroll-${type}-${year}-${month}.pdf"`,
        },
      });
    }

    return jsonOk({ rows, year, month, type, totals: { totalGross, totalNet, count: payrolls.length } });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
