import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { prisma } from "./prisma";
import { getDefaultLetterhead } from "./document-generator";
import { getUploadRoot } from "./files";
import { formatDate, fullName } from "./utils";

/** Load letterhead draw helper by regenerating via generateDocumentPdf-compatible layout. */
async function drawBorders(doc: jsPDF) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 10;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.rect(marginX, 8, pageWidth - marginX * 2, pageHeight - 16);
  doc.setLineWidth(0.25);
  doc.rect(marginX + 1.5, 9.5, pageWidth - marginX * 2 - 3, pageHeight - 19);
}

export async function generateAssetHandoverPdf(assignmentId: number) {
  const assignment = await prisma.assetAssignment.findUniqueOrThrow({
    where: { id: assignmentId },
    include: {
      asset: {
        include: {
          category: true,
          systemConfiguration: true,
        },
      },
      employee: {
        include: { department: true, designation: true },
      },
    },
  });

  const letterhead = await getDefaultLetterhead();
  const { loadLetterheadLogo } = await import("./document-generator");
  const logo = await loadLetterheadLogo(letterhead.logoPath);

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  await drawBorders(doc);

  if (logo) {
    doc.addImage(logo.dataUrl, logo.format, (pageWidth - 58) / 2, 12, 58, 22);
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(15, 118, 110);
    doc.text(letterhead.companyName, pageWidth / 2, 22, { align: "center" });
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("EMPLOYEE ASSET HANDOVER FORM", pageWidth / 2, 42, { align: "center" });
  doc.setDrawColor(15, 118, 110);
  doc.setLineWidth(0.5);
  doc.line(pageWidth / 2 - 45, 45, pageWidth / 2 + 45, 45);

  const empName = fullName(assignment.employee.firstName, assignment.employee.lastName);
  const asset = assignment.asset;
  const cfg = asset.systemConfiguration;

  autoTable(doc, {
    startY: 52,
    theme: "grid",
    styles: { fontSize: 9, cellPadding: 2.2 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 55 }, 1: { cellWidth: 125 } },
    body: [
      ["Employee Name", empName],
      ["Employee ID", assignment.employee.employeeCode],
      ["Department", assignment.employee.department?.name || "—"],
      ["Designation", assignment.employee.designation?.name || "—"],
      ["Asset ID", asset.assetCode],
      ["Asset Name", asset.name],
      ["Category", asset.category.name],
      ["Brand / Model", [asset.brand, asset.model].filter(Boolean).join(" / ") || "—"],
      ["Serial Number", asset.serialNumber || "—"],
      ["Assignment Date", formatDate(assignment.assignedAt)],
      ["Expected Return", formatDate(assignment.expectedReturnAt)],
      ["Asset Condition", assignment.conditionAtAssign],
      ["Accessories Included", assignment.accessories || "—"],
      ["Remarks", assignment.remarks || "—"],
    ],
  });

  let y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120) + 8;

  if (cfg) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("System Configuration", 18, y);
    y += 4;
    autoTable(doc, {
      startY: y,
      theme: "grid",
      styles: { fontSize: 8.5, cellPadding: 2 },
      headStyles: { fillColor: [51, 65, 85], textColor: 255 },
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 55 }, 1: { cellWidth: 125 } },
      body: [
        ["System Name", cfg.systemName || "—"],
        ["CPU Brand", cfg.cpuBrand || "—"],
        ["Monitor Brand", cfg.monitorBrand || "—"],
        ["Processor / CPU", cfg.processor || "—"],
        ["RAM", cfg.ramCapacity || "—"],
        ["Primary storage type", cfg.storageType || "—"],
        ["SSD Size", cfg.ssdCapacity || "—"],
        ["HDD", cfg.hddCapacity || "—"],
        ["Graphics", cfg.graphicsCard || "—"],
        ["Operating System", cfg.operatingSystem || "—"],
        ["Architecture", cfg.architecture || "—"],
      ],
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 10;
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  const ack =
    "I acknowledge receipt of the above asset(s) in the stated condition and agree to use them as per company IT policy. I will return the asset(s) upon request or at the end of employment.";
  const lines = doc.splitTextToSize(ack, pageWidth - 36);
  doc.text(lines, 18, y);
  y += lines.length * 5 + 14;

  doc.setFont("helvetica", "bold");
  doc.text("Employee Acknowledgement", 18, y);
  doc.text("HR / IT Authorized Signature", pageWidth / 2 + 10, y);
  y += 18;
  doc.setDrawColor(100);
  doc.line(18, y, 80, y);
  doc.line(pageWidth / 2 + 10, y, pageWidth - 18, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text("Signature / Date", 18, y);
  doc.text("Signature / Date", pageWidth / 2 + 10, y);

  // Footer — keep fully inside the double page border
  const pageHeight = doc.internal.pageSize.getHeight();
  const innerBottom = pageHeight - 9.5;
  const lineGap = 4;
  const maxW = pageWidth - 28;
  doc.setFontSize(7.5);
  const addressLines = letterhead.addressLine1
    ? (doc.splitTextToSize(letterhead.addressLine1, maxW) as string[])
    : [];
  const contact = [
    letterhead.phone ? `Phone No : ${letterhead.phone}` : "",
    letterhead.email ? `E-MAIL : ${letterhead.email}` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const footerLines = [
    ...addressLines,
    ...(contact ? [contact] : []),
    ...(!addressLines.length && !contact ? [letterhead.companyName] : []),
  ];
  const website = letterhead.website?.trim() || "";
  const totalLines = footerLines.length + (website ? 1 : 0);
  const separatorY = innerBottom - 5 - Math.max(totalLines, 1) * lineGap - 3;

  doc.setDrawColor(15, 118, 110);
  doc.setLineWidth(0.45);
  doc.line(14, separatorY, pageWidth - 14, separatorY);
  doc.setTextColor(51, 65, 85);
  let textY = separatorY + 4.5;
  for (const line of footerLines) {
    doc.text(line, pageWidth / 2, textY, { align: "center" });
    textY += lineGap;
  }
  if (website) {
    doc.setTextColor(15, 118, 110);
    doc.text(website, pageWidth / 2, textY, { align: "center" });
  }

  const buffer = Buffer.from(doc.output("arraybuffer"));
  const folder = path.join("assets", String(asset.id), "handover");
  const dir = path.join(getUploadRoot(), folder);
  await mkdir(dir, { recursive: true });
  const fileName = `handover-${assignment.asset.assetCode}-${assignment.id}.pdf`;
  const relativePath = `${folder}/${fileName}`.replace(/\\/g, "/");
  await writeFile(path.join(getUploadRoot(), relativePath), buffer);

  await prisma.assetAssignment.update({
    where: { id: assignmentId },
    data: { handoverPdfPath: relativePath },
  });

  return { buffer, relativePath, fileName };
}
