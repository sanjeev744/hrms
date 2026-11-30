import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canViewPayslip } from "@/lib/permissions";
import { getCompanySettings } from "@/lib/settings";
import { getUploadRoot } from "@/lib/files";
import { fullName } from "@/lib/utils";
import { writePayrollAudit } from "@/lib/payroll";

type Ctx = { params: { id: string } };

function monthName(month: number) {
  return new Date(2000, month - 1, 1).toLocaleString("en", { month: "long" });
}

export async function GET(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = Number(ctx.params.id);
    const download = new URL(request.url).searchParams.get("download") === "1";

    const payroll = await prisma.payroll.findUnique({
      where: { id },
      include: {
        employee: { include: { department: true, designation: true } },
        earnings: true,
        deductions: true,
        payslip: true,
      },
    });
    if (!payroll) return jsonError("Payroll not found", 404);
    if (!canViewPayslip(user, payroll.employeeId)) return jsonError("Forbidden", 403);

    if (!["APPROVED", "LOCKED", "PAID", "REVIEWED"].includes(payroll.status) && user.role === "EMPLOYEE") {
      return jsonError("Payslip not available yet.", 400);
    }

    const company = await getCompanySettings();
    const doc = new jsPDF();
    const emp = payroll.employee;

    doc.setFontSize(16);
    doc.text(company.company_name || "Company", 14, 18);
    doc.setFontSize(10);
    doc.text(company.company_address || "", 14, 24);
    doc.setFontSize(14);
    doc.text("Salary Slip", 150, 18);
    doc.setFontSize(10);
    doc.text(`${monthName(payroll.month)} ${payroll.year}`, 150, 24);

    doc.setFontSize(11);
    autoTable(doc, {
      startY: 32,
      theme: "plain",
      body: [
        ["Employee ID", emp.employeeCode, "Department", emp.department?.name || "—"],
        ["Name", fullName(emp.firstName, emp.lastName), "Designation", emp.designation?.name || "—"],
        [
          "Paid Days",
          String(payroll.payableDays),
          "Payment Status",
          payroll.paymentStatus,
        ],
      ],
      styles: { fontSize: 9, cellPadding: 2 },
    });

    const startY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;

    autoTable(doc, {
      startY,
      head: [["Earnings", "Amount (INR)", "Deductions", "Amount (INR)"]],
      body: (() => {
        const max = Math.max(payroll.earnings.length, payroll.deductions.length, 1);
        const rows = [];
        for (let i = 0; i < max; i++) {
          const e = payroll.earnings[i];
          const d = payroll.deductions[i];
          rows.push([
            e?.label || "",
            e ? Number(e.amount).toFixed(2) : "",
            d?.label || "",
            d ? Number(d.amount).toFixed(2) : "",
          ]);
        }
        return rows;
      })(),
      styles: { fontSize: 9 },
      headStyles: { fillColor: [15, 118, 110] },
    });

    const y2 = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
    doc.setFontSize(10);
    doc.text(`Gross Salary: ${Number(payroll.grossSalary).toFixed(2)}`, 14, y2);
    doc.text(`Total Deductions: ${Number(payroll.totalDeductions).toFixed(2)}`, 14, y2 + 6);
    doc.setFontSize(12);
    doc.text(`Net Payable: INR ${Number(payroll.netSalary).toFixed(2)}`, 14, y2 + 14);

    if (payroll.paymentDate) {
      doc.setFontSize(9);
      doc.text(
        `Payment Date: ${payroll.paymentDate.toISOString().slice(0, 10)}  Ref: ${payroll.paymentReference || "—"}`,
        14,
        y2 + 22
      );
    }

    doc.setFontSize(8);
    doc.text("This is a system-generated payslip.", 14, 285);

    const buffer = Buffer.from(doc.output("arraybuffer"));
    const folder = path.join(getUploadRoot(), "payslips");
    await mkdir(folder, { recursive: true });
    const fileName = `payslip-${emp.employeeCode}-${payroll.year}-${String(payroll.month).padStart(2, "0")}.pdf`;
    const relative = path.join("payslips", fileName).replace(/\\/g, "/");
    await writeFile(path.join(getUploadRoot(), relative), buffer);

    await prisma.payslip.upsert({
      where: { payrollId: id },
      create: {
        payrollId: id,
        employeeId: payroll.employeeId,
        year: payroll.year,
        month: payroll.month,
        fileName,
        filePath: relative,
      },
      update: {
        fileName,
        filePath: relative,
        generatedAt: new Date(),
      },
    });

    await writePayrollAudit(id, user.id, "GENERATE_PAYSLIP");

    if (download) {
      return new Response(buffer, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${fileName}"`,
        },
      });
    }

    return jsonOk({ fileName, filePath: relative });
  });
}
