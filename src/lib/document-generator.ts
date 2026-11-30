import { mkdir, writeFile, readFile } from "fs/promises";
import path from "path";
import { jsPDF, GState } from "jspdf";
import autoTable from "jspdf-autotable";
import { prisma } from "./prisma";
import { getCompanySettings } from "./settings";
import { fullName, formatDate } from "./utils";
import { getUploadRoot } from "./files";
import { htmlToPlain } from "./rich-text";

export type DocVars = Record<string, string>;

export function applyPlaceholders(content: string, vars: DocVars) {
  return content.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    const val = vars[key];
    return val != null && val !== "" ? val : `{{${key}}}`;
  });
}

export async function buildEmployeeDocumentVars(
  employeeId: number,
  extras: DocVars = {}
): Promise<DocVars> {
  const [employee, settings, letterhead, salary] = await Promise.all([
    prisma.employee.findUniqueOrThrow({
      where: { id: employeeId },
      include: { department: true, designation: true },
    }),
    getCompanySettings(),
    prisma.companyLetterhead.findFirst({
      where: { isDefault: true, isActive: true },
    }),
    prisma.employeeSalary.findFirst({
      where: { employeeId, status: "ACTIVE" },
      orderBy: { effectiveFrom: "desc" },
    }),
  ]);

  const monthly = salary ? Number(salary.grossSalary) : 0;
  const name = fullName(employee.firstName, employee.lastName);

  return {
    employee_name: name,
    employee_id: employee.employeeCode,
    first_name: employee.firstName,
    last_name: employee.lastName,
    designation: employee.designation?.name || "",
    department: employee.department?.name || "",
    joining_date: formatDate(employee.joiningDate),
    relieving_date: extras.relieving_date || "",
    document_date: extras.document_date || formatDate(new Date()),
    monthly_salary: monthly ? `₹${monthly.toLocaleString("en-IN")}` : "",
    annual_salary: monthly ? `₹${(monthly * 12).toLocaleString("en-IN")}` : "",
    basic_salary: salary ? `₹${Number(salary.basicSalary).toLocaleString("en-IN")}` : "",
    company_name: letterhead?.companyName || settings.company_name,
    company_address:
      letterhead?.addressLine1 ||
      settings.company_address ||
      "TDI South Ex II, SCO 421-422, Sector 117, Sahibzada Ajit Singh Nagar, Punjab 160055",
    company_phone: letterhead?.phone || settings.company_phone || "077430 27656",
    company_email: letterhead?.email || settings.company_email || "sanjeevkambojekrocx@gmail.com",
    company_website: letterhead?.website || "",
    hr_name: extras.hr_name || "HR Manager",
    authorized_signatory: extras.authorized_signatory || "Authorized Signatory",
    gender_title: employee.gender === "FEMALE" ? "Ms." : "Mr.",
    pronoun: employee.gender === "FEMALE" ? "her" : "him",
    possessive: employee.gender === "FEMALE" ? "her" : "his",
    subject_pronoun: employee.gender === "FEMALE" ? "she" : "he",
    ...extras,
  };
}

export async function getDefaultLetterhead() {
  let lh = await prisma.companyLetterhead.findFirst({
    where: { isDefault: true, isActive: true },
  });
  if (!lh) {
    const settings = await getCompanySettings();
    lh = await prisma.companyLetterhead.create({
      data: {
        name: "Default Letterhead",
        isDefault: true,
        logoPath: "letterhead/logo.jpeg",
        companyName: settings.company_name || "Ekrocx Technologies",
        addressLine1:
          settings.company_address ||
          "TDI South Ex II, SCO 421-422, Sector 117, Sahibzada Ajit Singh Nagar, Punjab 160055",
        phone: settings.company_phone || "077430 27656",
        email: settings.company_email || "sanjeevkambojekrocx@gmail.com",
        website: "https://ekrocx.com/",
        footerText:
          "TDI South Ex II, SCO 421-422, Sector 117, Sahibzada Ajit Singh Nagar, Punjab 160055  Phone No : 077430 27656, E-MAIL : sanjeevkambojekrocx@gmail.com",
        confidentialityNote: "This document is confidential and intended for the addressee only.",
        primaryColor: "#0f766e",
      },
    });
  }
  return lh;
}

function wrapText(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  onNewPage?: () => void
) {
  const lines = doc.splitTextToSize(text, maxWidth) as string[];
  let cursor = y;
  for (const line of lines) {
    if (cursor > 248) {
      doc.addPage();
      onNewPage?.();
      cursor = 45;
    }
    doc.text(line, x, cursor);
    cursor += lineHeight;
  }
  return cursor;
}

type WatermarkLogo = { dataUrl: string; format: "PNG" | "JPEG" };

/** Draw a faint centered logo on the current page (call before page content). */
export function paintCompanyWatermark(
  doc: jsPDF,
  logo: WatermarkLogo | null | undefined,
  opacity = 0.1
) {
  if (!logo) return;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const wmW = 120;
  const wmH = 46;
  const x = (pageWidth - wmW) / 2;
  const y = (pageHeight - wmH) / 2 - 8;

  try {
    doc.saveGraphicsState();
    const G =
      GState ||
      (doc as unknown as { GState?: typeof GState }).GState ||
      (jsPDF as unknown as { GState?: typeof GState }).GState;
    if (G) {
      doc.setGState(new G({ opacity }));
    }
    doc.addImage(logo.dataUrl, logo.format, x, y, wmW, wmH, undefined, "FAST");
    doc.restoreGraphicsState();
  } catch {
    try {
      doc.addImage(logo.dataUrl, logo.format, x + 20, y + 8, wmW - 40, wmH - 16, undefined, "FAST");
    } catch {
      /* ignore */
    }
  }
}

/** Light centered company-logo watermark behind page content. */
export async function drawCompanyWatermark(
  doc: jsPDF,
  letterhead?: { logoPath?: string | null } | null,
  opacity = 0.1
) {
  const logo = await loadLetterheadLogo(letterhead?.logoPath);
  paintCompanyWatermark(doc, logo, opacity);
}

export async function loadLetterheadLogo(
  logoPath?: string | null
): Promise<{ dataUrl: string; format: "PNG" | "JPEG" } | null> {
  const settings = await getCompanySettings().catch(() => null);
  const settingLogo = settings?.company_logo || "";
  const candidates = [
    logoPath ? path.join(getUploadRoot(), logoPath) : "",
    settingLogo ? path.join(getUploadRoot(), settingLogo) : "",
    path.join(getUploadRoot(), "letterhead", "company-logo.png"),
    path.join(getUploadRoot(), "letterhead", "logo.png"),
    path.join(getUploadRoot(), "letterhead", "logo.jpeg"),
    path.join(process.cwd(), "public", "letterhead", "logo.png"),
    path.join(process.cwd(), "public", "letterhead", "logo.jpeg"),
    path.join(process.cwd(), "public", "letterhead", "ekrocx-logo-white.png"),
    path.join(process.cwd(), "public", "letterhead", "image1.jpeg"),
  ].filter(Boolean);

  for (const full of candidates) {
    try {
      const logoBuf = await readFile(full);
      const isPng = full.toLowerCase().endsWith(".png") || logoBuf[0] === 0x89;
      const format = isPng ? ("PNG" as const) : ("JPEG" as const);
      const mime = isPng ? "image/png" : "image/jpeg";
      return { dataUrl: `data:${mime};base64,${logoBuf.toString("base64")}`, format };
    } catch {
      // try next
    }
  }
  return null;
}

function footerPhoneText(phone?: string | null) {
  if (!phone?.trim()) return "";
  const cleaned = phone.trim();
  return /^phone\s*no\s*:/i.test(cleaned) ? cleaned : `Phone No : ${cleaned}`;
}

function footerAddressText(letterhead: {
  footerText?: string | null;
  addressLine1?: string | null;
  phone?: string | null;
  email?: string | null;
}) {
  return (
    letterhead.footerText ||
    [
      letterhead.addressLine1,
      footerPhoneText(letterhead.phone),
      letterhead.email ? `E-MAIL : ${letterhead.email}` : "",
    ]
      .filter(Boolean)
      .join("  ")
  );
}

/** Build footer lines kept inside the page border (no overlap). */
function buildCertificateFooterLines(
  doc: jsPDF,
  letterhead: {
    footerText?: string | null;
    addressLine1?: string | null;
    phone?: string | null;
    email?: string | null;
  },
  maxWidth: number
): string[] {
  const lines: string[] = [];
  const address = (letterhead.addressLine1 || "").trim();
  const phone = footerPhoneText(letterhead.phone);
  const email = letterhead.email?.trim() ? `E-MAIL : ${letterhead.email.trim()}` : "";
  const contact = [phone, email].filter(Boolean).join(", ");

  if (address) {
    lines.push(...(doc.splitTextToSize(address, maxWidth) as string[]));
  } else if (letterhead.footerText?.trim()) {
    // Prefer splitting long combined footerText into readable lines
    const raw = letterhead.footerText.trim();
    const phoneSplit = raw.split(/\s{2,}(?=Phone\s*No\s*:)/i);
    if (phoneSplit.length > 1) {
      lines.push(...(doc.splitTextToSize(phoneSplit[0].trim(), maxWidth) as string[]));
      lines.push(...(doc.splitTextToSize(phoneSplit.slice(1).join(" ").trim(), maxWidth) as string[]));
    } else {
      lines.push(...(doc.splitTextToSize(raw, maxWidth) as string[]));
    }
  }

  if (contact) {
    // Avoid duplicating phone/email if already present in footerText lines
    const joined = lines.join(" ").toLowerCase();
    if (!joined.includes("phone") && !joined.includes("e-mail") && !joined.includes("email")) {
      lines.push(...(doc.splitTextToSize(contact, maxWidth) as string[]));
    } else if (address) {
      lines.push(...(doc.splitTextToSize(contact, maxWidth) as string[]));
    }
  }

  return lines;
}

/** Sample certificate style: page border + logo at top + address footer. */
async function drawSampleLetterhead(
  doc: jsPDF,
  letterhead: Awaited<ReturnType<typeof getDefaultLetterhead>>,
  options?: { drawLogo?: boolean; documentCode?: string | null }
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 10;
  const outerTop = 8;
  const outerBottomPad = 8;
  const innerInset = 1.5;
  const footerBottomPad = 5;
  const lineGap = 4;
  const drawLogo = options?.drawLogo !== false;
  const logo = drawLogo ? await loadLetterheadLogo(letterhead.logoPath) : null;
  const pageCount = doc.getNumberOfPages();

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);

    const outerH = pageHeight - outerTop - outerBottomPad;
    const innerBottom = outerTop + outerH - innerInset; // inside bottom edge of inner border

    // Outer page border on every template
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.6);
    doc.rect(marginX, outerTop, pageWidth - marginX * 2, outerH);

    // Inner thin border
    doc.setLineWidth(0.25);
    doc.rect(
      marginX + innerInset,
      outerTop + innerInset,
      pageWidth - marginX * 2 - innerInset * 2,
      outerH - innerInset * 2
    );

    // Header: logo only (centered)
    if (logo) {
      const logoW = 58;
      const logoH = 22;
      doc.addImage(logo.dataUrl, logo.format, (pageWidth - logoW) / 2, 12, logoW, logoH);
    }

    const maxFooterWidth = pageWidth - marginX * 2 - 14;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    const footerLines = buildCertificateFooterLines(doc, letterhead, maxFooterWidth);
    const website = letterhead.website?.trim() || "";
    const totalFooterLines = footerLines.length + (website ? 1 : 0);
    const footerTextHeight = Math.max(totalFooterLines, 1) * lineGap;
    const separatorY = innerBottom - footerBottomPad - footerTextHeight - 3;

    // Doc number sits above the footer band (inside border)
    if (options?.documentCode) {
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(`Doc No: ${options.documentCode}`, marginX + 4, separatorY - 3);
    }

    // Footer separator
    doc.setDrawColor(15, 118, 110);
    doc.setLineWidth(0.45);
    doc.line(marginX + 4, separatorY, pageWidth - marginX - 4, separatorY);

    // Footer text — drawn top-to-bottom, fully above the inner border
    let textY = separatorY + 4.5;
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    for (const line of footerLines) {
      if (textY > innerBottom - 2) break;
      doc.text(line, pageWidth / 2, textY, { align: "center" });
      textY += lineGap;
    }
    if (website && textY <= innerBottom - 2) {
      doc.setTextColor(15, 118, 110);
      doc.text(website, pageWidth / 2, textY, { align: "center" });
    }
  }
}

export async function generateDocumentPdf(params: {
  title: string;
  body: string;
  documentCode?: string;
  includeSignature?: boolean;
  includeStamp?: boolean;
  includeWatermark?: boolean;
  signaturePath?: string | null;
  stampPath?: string | null;
  signatoryName?: string | null;
}): Promise<{ buffer: Buffer; relativePath: string; fileName: string }> {
  const { loadImageAsset, getSignatureAssets } = await import("./signature-assets");
  const letterhead = await getDefaultLetterhead();
  const assets = await getSignatureAssets();
  const includeSignature = params.includeSignature !== false;
  const includeStamp = params.includeStamp === true;
  const includeWatermark = params.includeWatermark !== false;
  const signaturePath = params.signaturePath ?? assets.signaturePath;
  const stampPath = params.stampPath ?? assets.stampPath;
  const signatoryName = params.signatoryName || assets.signatoryName || "Authorized Signatory";

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 18;
  const contentWidth = pageWidth - marginX * 2;
  const watermarkLogo = includeWatermark
    ? await loadLetterheadLogo(letterhead.logoPath)
    : null;
  const paintWm = () => paintCompanyWatermark(doc, watermarkLogo);

  // Watermark first so it sits behind title/body/signature
  paintWm();

  // Title
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  const titleY = 48;
  doc.text(params.title.toUpperCase(), pageWidth / 2, titleY, { align: "center" });
  doc.setDrawColor(15, 118, 110);
  doc.setLineWidth(0.6);
  doc.line(pageWidth / 2 - 35, titleY + 3, pageWidth / 2 + 35, titleY + 3);

  // Body (supports HTML from rich text editor)
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  const paragraphs = htmlToPlain(params.body)
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n/g, " ").trim())
    .filter(Boolean);

  let y = 62;
  for (const p of paragraphs) {
    if (/^to whom it may concern/i.test(p)) {
      doc.setFont("helvetica", "bold");
      doc.text(p, marginX, y);
      doc.setFont("helvetica", "normal");
      y += 10;
      continue;
    }
    if (/^authorized signatory/i.test(p) || /^hr manager/i.test(p)) {
      // Signature block is drawn separately with image + stamp.
      continue;
    }
    y = wrapText(doc, p, marginX, y, contentWidth, 6, paintWm) + 6;
  }

  // Authorized Signatory block (kept above footer band ~50mm from page bottom)
  const pageHeight = doc.internal.pageSize.getHeight();
  const footerReserved = 52;
  const maxSignatoryBottom = pageHeight - footerReserved;
  const stampImg = includeStamp ? await loadImageAsset(stampPath) : null;
  const signatureImg = includeSignature ? await loadImageAsset(signaturePath) : null;
  const showSignatory = includeSignature || includeStamp || !!stampImg || !!signatureImg;

  if (showSignatory) {
    const blockHeight = signatureImg || stampImg ? 44 : 28;
    let blockY = Math.max(y + 10, 185);
    if (blockY + blockHeight > maxSignatoryBottom) {
      doc.addPage();
      paintWm();
      blockY = 50;
    }

    const stampX = marginX;
    const signX = pageWidth - marginX - 58;

    if (stampImg) {
      doc.addImage(stampImg.dataUrl, stampImg.format, stampX, blockY, 34, 34);
    }

    if (signatureImg) {
      doc.addImage(signatureImg.dataUrl, signatureImg.format, signX, blockY + 2, 50, 22);
    } else if (includeSignature) {
      // Signature line when no image is uploaded yet
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.35);
      doc.line(signX, blockY + 18, signX + 52, blockY + 18);
    }

    // Single bold label only (avoid duplicate "Authorized Signatory")
    const displayName = (signatoryName || "Authorized Signatory").trim() || "Authorized Signatory";
    const nameY = signatureImg ? blockY + 28 : blockY + 24;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(displayName, signX, nameY);

    if (signatureImg || stampImg) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text("Digitally signed with company stamp", signX, nameY + 5);
    }
  }

  await drawSampleLetterhead(doc, letterhead, {
    documentCode: params.documentCode || null,
  });

  const buffer = Buffer.from(doc.output("arraybuffer"));
  const fileName = `${(params.documentCode || "DOC").replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;
  const relative = path.join("generated-documents", fileName).replace(/\\/g, "/");
  await mkdir(path.join(getUploadRoot(), "generated-documents"), { recursive: true });
  await writeFile(path.join(getUploadRoot(), relative), buffer);
  return { buffer, relativePath: relative, fileName };
}

export async function nextDocumentCode() {
  const last = await prisma.generatedDocument.findFirst({
    orderBy: { id: "desc" },
    select: { id: true },
  });
  const next = (last?.id || 0) + 1;
  return `DOC-${String(next).padStart(5, "0")}`;
}

function money(n: unknown) {
  const v = Number(n ?? 0);
  return `₹${v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export async function buildPayrollDocumentVars(
  employeeId: number,
  payrollId?: number,
  year?: number,
  month?: number
): Promise<{ vars: DocVars; payrollId: number } | null> {
  const payroll = payrollId
    ? await prisma.payroll.findFirst({
        where: { id: payrollId, employeeId },
        include: { earnings: true, deductions: true },
      })
    : year && month
      ? await prisma.payroll.findFirst({
          where: { employeeId, year, month },
          include: { earnings: true, deductions: true },
          orderBy: { id: "desc" },
        })
      : await prisma.payroll.findFirst({
          where: {
            employeeId,
            status: { in: ["APPROVED", "LOCKED", "PAID", "REVIEWED"] },
          },
          include: { earnings: true, deductions: true },
          orderBy: [{ year: "desc" }, { month: "desc" }],
        });

  if (!payroll) return null;

  const bonuses = payroll.earnings
    .filter((e) => e.category === "PERFORMANCE_BONUS" || e.category === "OTHER")
    .reduce((s, e) => s + Number(e.amount), 0);

  const allowances = Number(payroll.hra) + Number(payroll.otherAllowances);

  return {
    payrollId: payroll.id,
    vars: {
      salary_month: String(payroll.month).padStart(2, "0"),
      salary_year: String(payroll.year),
      basic_salary: money(payroll.basicSalary),
      allowances: money(allowances),
      gross_salary: money(payroll.grossSalary),
      present_days: String(Number(payroll.presentDays)),
      unpaid_leaves: String(Number(payroll.unpaidLeaveDays)),
      half_days: String(Number(payroll.halfDays)),
      attendance_deductions: money(payroll.attendanceDeductions),
      other_deductions: money(payroll.otherDeductions),
      bonuses: money(bonuses),
      net_salary: money(payroll.netSalary),
      payment_status: payroll.paymentStatus,
      monthly_salary: money(payroll.grossSalary),
      annual_salary: money(Number(payroll.grossSalary) * 12),
    },
  };
}

function slipAmount(n: unknown) {
  const v = Number(n ?? 0);
  if (!v) return "-";
  return `${Math.round(v).toLocaleString("en-IN")}/-`;
}

function ordinalDay(d: Date) {
  const day = d.getUTCDate();
  const j = day % 10;
  const k = day % 100;
  const suffix =
    j === 1 && k !== 11 ? "st" : j === 2 && k !== 12 ? "nd" : j === 3 && k !== 13 ? "rd" : "th";
  return `${day}${suffix} ${d.toLocaleString("en", { month: "long", timeZone: "UTC" })} ${d.getUTCFullYear()}`;
}

export type PayslipTableModel = {
  companyName: string;
  companyAddress: string;
  periodLabel: string;
  employeeCode: string;
  employeeName: string;
  bankName: string;
  bankAccountNo: string;
  joiningDate: string;
  workedDays: string;
  accountNo: string;
  lwpDays: string;
  location: string;
  designation: string;
  department: string;
  earnings: Array<{ label: string; amount: string }>;
  deductions: Array<{ label: string; amount: string }>;
  grossEarnings: string;
  grossDeductions: string;
  netPay: string;
};

export async function buildPayslipTableModel(
  employeeId: number,
  payrollId: number
): Promise<PayslipTableModel> {
  const [letterhead, payroll] = await Promise.all([
    getDefaultLetterhead(),
    prisma.payroll.findUniqueOrThrow({
      where: { id: payrollId },
      include: {
        employee: { include: { department: true, designation: true } },
        salary: true,
        earnings: true,
        deductions: true,
      },
    }),
  ]);

  if (payroll.employeeId !== employeeId) {
    throw new Error("Payroll does not belong to employee");
  }

  const emp = payroll.employee;
  const salary = payroll.salary;
  const monthLabel = new Date(2000, payroll.month - 1, 1).toLocaleString("en", { month: "long" });

  const earnings: Array<{ label: string; amount: string }> = [
    { label: "Basic", amount: slipAmount(payroll.basicSalary) },
  ];
  if (Number(payroll.hra) > 0) earnings.push({ label: "HRA", amount: slipAmount(payroll.hra) });
  if (Number(payroll.otherAllowances) > 0) {
    earnings.push({ label: "Other Allowances", amount: slipAmount(payroll.otherAllowances) });
  }
  for (const e of payroll.earnings) {
    earnings.push({ label: e.label, amount: slipAmount(e.amount) });
  }

  const deductions: Array<{ label: string; amount: string }> = [];
  if (Number(payroll.attendanceDeductions) > 0) {
    deductions.push({ label: "Attendance Deduction", amount: slipAmount(payroll.attendanceDeductions) });
  }
  if (Number(payroll.otherDeductions) > 0) {
    deductions.push({ label: "Other Deductions", amount: slipAmount(payroll.otherDeductions) });
  }
  for (const d of payroll.deductions) {
    deductions.push({ label: d.label, amount: slipAmount(d.amount) });
  }

  return {
    companyName: (letterhead.companyName || "EKROCX TECHNOLOGIES").toUpperCase(),
    companyAddress:
      letterhead.addressLine1 ||
      "TDI South Ex II, SCO 421-422, Sector 117, Sahibzada Ajit Singh Nagar, Punjab 160055",
    periodLabel: `${monthLabel} ${payroll.year}`,
    employeeCode: emp.employeeCode,
    employeeName: fullName(emp.firstName, emp.lastName),
    bankName: salary?.bankName || "-",
    bankAccountNo: salary?.bankAccountNo || "-",
    joiningDate: ordinalDay(emp.joiningDate),
    workedDays: String(Number(payroll.payableDays) || Number(payroll.presentDays) || "-"),
    accountNo: salary?.bankAccountNo || "-",
    lwpDays: Number(payroll.unpaidLeaveDays) ? String(Number(payroll.unpaidLeaveDays)) : "-",
    location: emp.workLocation || "-",
    designation: emp.designation?.name || "-",
    department: emp.department?.name || "-",
    earnings,
    deductions,
    grossEarnings: slipAmount(payroll.grossSalary || payroll.totalEarnings),
    grossDeductions: slipAmount(payroll.totalDeductions),
    netPay: slipAmount(payroll.netSalary),
  };
}

export function buildPayslipHtml(
  model: PayslipTableModel,
  options?: { logoUrl?: string; footerText?: string; website?: string | null }
) {
  const maxRows = Math.max(model.earnings.length, model.deductions.length, 1);
  const earnDeductRows: string[] = [];
  for (let i = 0; i < maxRows; i++) {
    const e = model.earnings[i];
    const d = model.deductions[i];
    earnDeductRows.push(`<tr>
      <td style="border:1px solid #111;padding:6px">${e?.label || ""}</td>
      <td style="border:1px solid #111;padding:6px;text-align:right">${e?.amount || ""}</td>
      <td style="border:1px solid #111;padding:6px">${d?.label || ""}</td>
      <td style="border:1px solid #111;padding:6px;text-align:right">${d?.amount || ""}</td>
    </tr>`);
  }

  const logoUrl = options?.logoUrl || "/letterhead/logo.jpeg";
  const footer =
    options?.footerText ||
    `${model.companyAddress}`;

  return `<div class="payslip-sheet" style="font-family:Arial,sans-serif;color:#111;max-width:720px;margin:0 auto;border:2px solid #0f172a;padding:16px 18px 12px;box-sizing:border-box">
  <div style="border:1px solid #0f172a;padding:14px 12px 10px">
    <div style="text-align:center;margin-bottom:12px">
      <img src="${logoUrl}" alt="Logo" style="height:56px;width:auto;max-width:240px;object-fit:contain" />
      <div style="font-size:16px;font-weight:700;letter-spacing:0.4px;margin-top:8px">${model.companyName}</div>
      <div style="font-size:11px;margin-top:3px">${model.companyAddress}</div>
    </div>
    <table style="width:100%;border-collapse:collapse;border:1px solid #111;font-size:12px;margin-bottom:0">
      <tr><td colspan="4" style="border:1px solid #111;text-align:center;font-weight:700;padding:8px">Payslip for ${model.periodLabel}</td></tr>
      <tr>
        <td style="border:1px solid #111;padding:6px;width:22%;font-weight:600">Employee ID</td>
        <td style="border:1px solid #111;padding:6px;width:28%">${model.employeeCode}</td>
        <td style="border:1px solid #111;padding:6px;width:22%;font-weight:600">Name</td>
        <td style="border:1px solid #111;padding:6px;width:28%">${model.employeeName}</td>
      </tr>
      <tr>
        <td style="border:1px solid #111;padding:6px;font-weight:600">Bank</td>
        <td style="border:1px solid #111;padding:6px">${model.bankName}</td>
        <td style="border:1px solid #111;padding:6px;font-weight:600">Bank A/c No.</td>
        <td style="border:1px solid #111;padding:6px">${model.bankAccountNo}</td>
      </tr>
      <tr>
        <td style="border:1px solid #111;padding:6px;font-weight:600">Date of joining</td>
        <td style="border:1px solid #111;padding:6px">${model.joiningDate}</td>
        <td style="border:1px solid #111;padding:6px;font-weight:600">Worked days</td>
        <td style="border:1px solid #111;padding:6px">${model.workedDays}</td>
      </tr>
      <tr>
        <td style="border:1px solid #111;padding:6px;font-weight:600">Account No.</td>
        <td style="border:1px solid #111;padding:6px">${model.accountNo}</td>
        <td style="border:1px solid #111;padding:6px;font-weight:600">LWP days</td>
        <td style="border:1px solid #111;padding:6px">${model.lwpDays}</td>
      </tr>
      <tr>
        <td style="border:1px solid #111;padding:6px;font-weight:600">Location</td>
        <td style="border:1px solid #111;padding:6px">${model.location}</td>
        <td style="border:1px solid #111;padding:6px;font-weight:600">Designation</td>
        <td style="border:1px solid #111;padding:6px">${model.designation}</td>
      </tr>
      <tr>
        <td style="border:1px solid #111;padding:6px;font-weight:600">Department</td>
        <td style="border:1px solid #111;padding:6px">${model.department}</td>
        <td style="border:1px solid #111;padding:6px"></td>
        <td style="border:1px solid #111;padding:6px"></td>
      </tr>
    </table>
    <table style="width:100%;border-collapse:collapse;border:1px solid #111;font-size:12px;margin-top:12px">
      <tr>
        <th style="border:1px solid #111;padding:6px;text-align:left;width:30%">Earnings</th>
        <th style="border:1px solid #111;padding:6px;text-align:right;width:20%">Amount in Rs.</th>
        <th style="border:1px solid #111;padding:6px;text-align:left;width:30%">Deductions</th>
        <th style="border:1px solid #111;padding:6px;text-align:right;width:20%">Amount in Rs.</th>
      </tr>
      ${earnDeductRows.join("")}
      <tr>
        <td style="border:1px solid #111;padding:6px;font-weight:700">Gross earnings</td>
        <td style="border:1px solid #111;padding:6px;text-align:right;font-weight:700">${model.grossEarnings}</td>
        <td style="border:1px solid #111;padding:6px;font-weight:700">Gross deductions</td>
        <td style="border:1px solid #111;padding:6px;text-align:right;font-weight:700">${model.grossDeductions}</td>
      </tr>
      <tr>
        <td colspan="4" style="border:1px solid #111;padding:10px;text-align:center;font-weight:700;font-size:14px">NET PAY ${model.netPay}</td>
      </tr>
    </table>
    <p style="text-align:center;font-size:12px;margin:16px 0 8px">Slip is system generated signatures not needed.</p>
    <div style="border-top:1px solid #0f766e;padding-top:8px;text-align:center;font-size:11px;color:#334155">
      ${footer}
      ${options?.website ? `<div style="color:#0f766e;margin-top:2px">${options.website}</div>` : ""}
    </div>
  </div>
</div>`;
}

export async function generatePayslipPdf(params: {
  employeeId: number;
  payrollId: number;
  documentCode: string;
}): Promise<{ buffer: Buffer; relativePath: string; fileName: string }> {
  const letterhead = await getDefaultLetterhead();
  const model = await buildPayslipTableModel(params.employeeId, params.payrollId);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 16;

  // Company name under logo area (logo drawn later with letterhead)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(0, 0, 0);
  doc.text(model.companyName, pageWidth / 2, 40, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text(model.companyAddress, pageWidth / 2, 45, {
    align: "center",
    maxWidth: pageWidth - marginX * 2,
  });

  autoTable(doc, {
    startY: 50,
    theme: "grid",
    styles: {
      fontSize: 9,
      cellPadding: 2.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      valign: "middle",
    },
    body: [
      [
        {
          content: `Payslip for ${model.periodLabel}`,
          colSpan: 4,
          styles: { halign: "center", fontStyle: "bold", fontSize: 10 },
        },
      ],
      ["Employee ID", model.employeeCode, "Name", model.employeeName],
      ["Bank", model.bankName, "Bank A/c No.", model.bankAccountNo],
      ["Date of joining", model.joiningDate, "Worked days", model.workedDays],
      ["Account No.", model.accountNo, "LWP days", model.lwpDays],
      ["Location", model.location, "Designation", model.designation],
      ["Department", model.department, "", ""],
    ],
    columnStyles: {
      0: { cellWidth: 40, fontStyle: "bold" },
      1: { cellWidth: 47 },
      2: { cellWidth: 40, fontStyle: "bold" },
      3: { cellWidth: 47 },
    },
    margin: { left: marginX, right: marginX },
    tableLineColor: [0, 0, 0],
    tableLineWidth: 0.25,
  });

  const afterInfoY =
    (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  const maxRows = Math.max(model.earnings.length, model.deductions.length, 1);
  const earnBody: string[][] = [];
  for (let i = 0; i < maxRows; i++) {
    const e = model.earnings[i];
    const d = model.deductions[i];
    earnBody.push([e?.label || "", e?.amount || "", d?.label || "", d?.amount || ""]);
  }
  earnBody.push([
    "Gross earnings",
    model.grossEarnings,
    "Gross deductions",
    model.grossDeductions,
  ]);

  autoTable(doc, {
    startY: afterInfoY,
    theme: "grid",
    head: [["Earnings", "Amount in Rs.", "Deductions", "Amount in Rs."]],
    body: earnBody,
    foot: [
      [
        {
          content: `NET PAY ${model.netPay}`,
          colSpan: 4,
          styles: { halign: "center", fontStyle: "bold", fontSize: 11 },
        },
      ],
    ],
    styles: {
      fontSize: 9,
      cellPadding: 2.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      valign: "middle",
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: "bold",
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
    },
    footStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
    },
    columnStyles: {
      0: { cellWidth: 48 },
      1: { cellWidth: 38, halign: "right" },
      2: { cellWidth: 48 },
      3: { cellWidth: 38, halign: "right" },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.row.index === earnBody.length - 1) {
        data.cell.styles.fontStyle = "bold";
      }
    },
    margin: { left: marginX, right: marginX },
    tableLineColor: [0, 0, 0],
    tableLineWidth: 0.25,
  });

  const endY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text("Slip is system generated signatures not needed.", pageWidth / 2, endY, {
    align: "center",
  });
  doc.setFontSize(7);
  doc.setTextColor(100, 100, 100);
  doc.text(`Doc No: ${params.documentCode}`, marginX, 272);

  // Logo top + address footer + page border (same as other templates)
  await drawSampleLetterhead(doc, letterhead);

  const buffer = Buffer.from(doc.output("arraybuffer"));
  const fileName = `${params.documentCode}.pdf`;
  const relative = path.join("generated-documents", fileName).replace(/\\/g, "/");
  await mkdir(path.join(getUploadRoot(), "generated-documents"), { recursive: true });
  await writeFile(path.join(getUploadRoot(), relative), buffer);
  return { buffer, relativePath: relative, fileName };
}

export async function ensureDocumentSeeds() {
  const variables = [
    { key: "employee_name", label: "Employee Name", source: "EMPLOYEE" },
    { key: "employee_id", label: "Employee ID", source: "EMPLOYEE" },
    { key: "designation", label: "Designation", source: "EMPLOYEE" },
    { key: "department", label: "Department", source: "EMPLOYEE" },
    { key: "joining_date", label: "Joining Date", source: "EMPLOYEE" },
    { key: "relieving_date", label: "Relieving Date", source: "MANUAL" },
    { key: "document_date", label: "Document Date", source: "SYSTEM" },
    { key: "monthly_salary", label: "Monthly Salary", source: "SALARY" },
    { key: "annual_salary", label: "Annual Salary", source: "SALARY" },
    { key: "company_name", label: "Company Name", source: "COMPANY" },
    { key: "company_address", label: "Company Address", source: "COMPANY" },
    { key: "hr_name", label: "HR Name", source: "MANUAL" },
    { key: "authorized_signatory", label: "Authorized Signatory", source: "MANUAL" },
  ];

  for (const v of variables) {
    await prisma.documentVariable.upsert({
      where: { key: v.key },
      update: { label: v.label, source: v.source },
      create: v,
    });
  }

  await getDefaultLetterhead();

  for (const [code, tpl] of Object.entries(DEFAULT_TEMPLATE_BODIES)) {
    const existing = await prisma.documentTemplate.findUnique({ where: { code } });
    if (existing) continue;
    const created = await prisma.documentTemplate.create({
      data: {
        code,
        name: tpl.name,
        category: tpl.category,
        content: tpl.content,
        isSystem: true,
        isActive: true,
        version: 1,
      },
    });
    await prisma.documentTemplateVersion.create({
      data: {
        templateId: created.id,
        version: 1,
        content: tpl.content,
        changeNote: "Initial system template",
      },
    });
  }
}

export const DEFAULT_TEMPLATE_BODIES: Record<string, { name: string; category: string; content: string }> = {
  EXPERIENCE_CERTIFICATE: {
    name: "Employee Experience Certificate",
    category: "CERTIFICATE",
    content: `To Whom It May Concern

This is to certify that {{gender_title}} {{employee_name}} has been employed with {{company_name}} as a {{designation}} from {{joining_date}} to {{relieving_date}}.

During {{possessive}} tenure with our organization, {{subject_pronoun}} was responsible for assigned duties and consistently demonstrated sincerity, professionalism, and dedication toward work.

We found {{pronoun}} to be hardworking, honest, and reliable. {{possessive}} contribution to the organization was valuable, and we appreciate the efforts put in during the period of employment.

We wish {{pronoun}} all the best for future endeavors.

Authorized Signatory`,
  },
  JOINING_LETTER: {
    name: "Joining Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

We are pleased to welcome you to {{company_name}} as {{designation}} in the {{department}} department, effective from {{joining_date}}.

Your Employee ID is {{employee_id}}. Please report to your reporting manager and complete joining formalities with the HR department.

We look forward to a successful association.

Authorized Signatory
{{company_name}}`,
  },
  APPOINTMENT_LETTER: {
    name: "Appointment Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

We are pleased to appoint you as {{designation}} in {{department}} at {{company_name}} with effect from {{joining_date}}.

Your gross monthly salary will be {{monthly_salary}} (Annual CTC: {{annual_salary}}), subject to statutory deductions as applicable.

Please sign and return a copy of this letter as acceptance of the terms of employment.

Authorized Signatory
{{company_name}}`,
  },
  OFFER_LETTER: {
    name: "Offer Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

We are delighted to offer you the position of {{designation}} in the {{department}} department at {{company_name}}.

Proposed joining date: {{joining_date}}
Proposed monthly gross salary: {{monthly_salary}}

Please confirm your acceptance of this offer by signing and returning this letter.

Authorized Signatory
{{company_name}}`,
  },
  RELIEVING_LETTER: {
    name: "Relieving Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

To Whom It May Concern

This is to certify that {{gender_title}} {{employee_name}} (Employee ID: {{employee_id}}), who was working with {{company_name}} as {{designation}}, has been relieved from {{possessive}} duties with effect from {{relieving_date}}.

{{subject_pronoun}} joined our organization on {{joining_date}} and has completed all exit formalities.

We wish {{pronoun}} success in {{possessive}} future endeavors.

Authorized Signatory
{{company_name}}`,
  },
  EMPLOYMENT_VERIFICATION: {
    name: "Employment Verification Certificate",
    category: "CERTIFICATE",
    content: `Date: {{document_date}}

To Whom It May Concern

This is to verify that {{gender_title}} {{employee_name}} (Employee ID: {{employee_id}}) is/was employed with {{company_name}} as {{designation}} in {{department}}.

Employment period: {{joining_date}} to {{relieving_date}}

This certificate is issued upon request for official purposes.

Authorized Signatory
{{company_name}}`,
  },
  SALARY_CERTIFICATE: {
    name: "Salary Certificate",
    category: "CERTIFICATE",
    content: `Date: {{document_date}}

To Whom It May Concern

This is to certify that {{gender_title}} {{employee_name}} (Employee ID: {{employee_id}}) is employed with {{company_name}} as {{designation}} in {{department}}.

{{possessive}} current monthly gross salary is {{monthly_salary}} (Basic: {{basic_salary}}).

This certificate is issued for official purposes.

Authorized Signatory
{{company_name}}`,
  },
  INCREMENT_LETTER: {
    name: "Increment Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

We are pleased to inform you that your salary has been revised. Your revised monthly gross salary is {{monthly_salary}}, effective from {{document_date}}.

We appreciate your contribution as {{designation}} and look forward to your continued performance.

Authorized Signatory
{{company_name}}`,
  },
  PROMOTION_LETTER: {
    name: "Promotion Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

We are pleased to promote you to the position of {{designation}} in {{department}}, effective from {{document_date}}.

Your revised monthly gross salary will be {{monthly_salary}}.

Congratulations on your promotion.

Authorized Signatory
{{company_name}}`,
  },
  WARNING_LETTER: {
    name: "Warning Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

This letter serves as a formal warning regarding the conduct/performance concern raised against you.

You are advised to improve immediately and adhere to company policies. Further instances may lead to disciplinary action as per company rules.

Employee ID: {{employee_id}}
Designation: {{designation}}

Authorized Signatory
{{company_name}}`,
  },
  INTERNSHIP_CERTIFICATE: {
    name: "Internship Certificate",
    category: "CERTIFICATE",
    content: `Date: {{document_date}}

To Whom It May Concern

This is to certify that {{gender_title}} {{employee_name}} has successfully completed an internship with {{company_name}} as {{designation}} from {{joining_date}} to {{relieving_date}}.

During the internship, {{subject_pronoun}} demonstrated sincerity and willingness to learn.

We wish {{pronoun}} success ahead.

Authorized Signatory
{{company_name}}`,
  },
  NOC: {
    name: "No Objection Certificate (NOC)",
    category: "CERTIFICATE",
    content: `Date: {{document_date}}

To Whom It May Concern

This is to certify that {{company_name}} has no objection to {{gender_title}} {{employee_name}} (Employee ID: {{employee_id}}), working as {{designation}}, for the purpose stated by the employee.

This NOC is issued on {{document_date}} upon request.

Authorized Signatory
{{company_name}}`,
  },
  FULL_AND_FINAL: {
    name: "Full and Final Settlement Letter",
    category: "LETTER",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

This letter confirms completion of your Full and Final settlement with {{company_name}}.

Employee ID: {{employee_id}}
Designation: {{designation}}
Date of Joining: {{joining_date}}
Date of Relieving: {{relieving_date}}

All dues, subject to applicable deductions, have been processed as per company policy.

Authorized Signatory
{{company_name}}`,
  },
  CUSTOM: {
    name: "Other Custom Document",
    category: "CUSTOM",
    content: `Date: {{document_date}}

Dear {{gender_title}} {{employee_name}},

[Enter custom content here]

Employee ID: {{employee_id}}
Designation: {{designation}}
Department: {{department}}

Authorized Signatory
{{company_name}}`,
  },
  SALARY_SLIP: {
    name: "Salary Slip / Payslip",
    category: "PAYSLIP",
    content: `<p><strong>Payslip table layout</strong> — employee details, earnings, and deductions are filled automatically from payroll in table format (as per company payslip). Select employee and payroll period, then Preview / Save / Download PDF.</p>
<p>Worked days: {{present_days}} | LWP: {{unpaid_leaves}} | Gross: {{gross_salary}} | Net: {{net_salary}}</p>`,
  },
};
