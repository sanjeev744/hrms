import { getCompanySettings } from "./settings";

export type JobOpeningEmailData = {
  title: string;
  department?: string | null;
  location?: string | null;
  employmentType?: string | null;
  experienceMin?: number | string | null;
  experienceMax?: number | string | null;
  skills?: string | null;
  description: string;
  responsibilities?: string | null;
  requirements?: string | null;
  benefits?: string | null;
  salaryRange?: string | null;
  applyEmail?: string | null;
  applyUrl?: string | null;
  technologyName?: string | null;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toLines(value?: string | null) {
  if (!value?.trim()) return [];
  return value
    .split(/\r?\n|•|;/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function experienceLabel(job: JobOpeningEmailData) {
  const min = job.experienceMin != null && job.experienceMin !== "" ? String(job.experienceMin) : "";
  const max = job.experienceMax != null && job.experienceMax !== "" ? String(job.experienceMax) : "";
  if (min && max) return `${min}–${max} years`;
  if (min) return `${min}+ years`;
  if (max) return `Up to ${max} years`;
  return "As per role";
}

function employmentLabel(type?: string | null) {
  switch ((type || "").toUpperCase()) {
    case "FULL_TIME":
      return "Full-time";
    case "PART_TIME":
      return "Part-time";
    case "CONTRACT":
      return "Contract";
    case "INTERN":
      return "Internship";
    default:
      return type || "Full-time";
  }
}

function listHtml(items: string[], accent: string) {
  if (!items.length) return "";
  return `
    <ul style="margin:0;padding:0 0 0 18px;color:#334155;font-size:14px;line-height:1.7;">
      ${items
        .map(
          (item) =>
            `<li style="margin:0 0 6px;"><span style="color:${accent};font-weight:700;">•</span> ${escapeHtml(item)}</li>`
        )
        .join("")}
    </ul>
  `;
}

export async function buildJobOpeningEmail(params: {
  candidateName: string;
  job: JobOpeningEmailData;
  customMessage?: string | null;
}) {
  const company = await getCompanySettings();
  const companyName = company.company_name || "Our Company";
  const accent = "#0f766e";
  const job = params.job;
  const applyEmail = job.applyEmail || company.company_email || "";
  const applyUrl = job.applyUrl || process.env.APP_URL || "http://localhost:3000";
  const responsibilities = toLines(job.responsibilities);
  const requirements = toLines(job.requirements);
  const benefits = toLines(job.benefits);
  const skills = toLines(job.skills).length
    ? toLines(job.skills)
    : (job.technologyName ? [job.technologyName] : []);

  const subject = `Job Opening: ${job.title} at ${companyName}`;

  const text = [
    `Dear ${params.candidateName},`,
    "",
    params.customMessage?.trim() ||
      `We have an exciting opportunity that may match your profile. Please find the job details below.`,
    "",
    `Position: ${job.title}`,
    `Company: ${companyName}`,
    job.department ? `Department: ${job.department}` : "",
    job.location ? `Location: ${job.location}` : "",
    `Employment type: ${employmentLabel(job.employmentType)}`,
    `Experience: ${experienceLabel(job)}`,
    job.salaryRange ? `Salary: ${job.salaryRange}` : "",
    "",
    job.description,
    "",
    applyEmail ? `Apply by email: ${applyEmail}` : "",
    applyUrl ? `Apply / learn more: ${applyUrl}` : "",
    "",
    `Regards,`,
    `${companyName} Talent Team`,
    "",
    "Office address:",
    "TDI South Ex II, SCO 421-422, Sector 117,",
    "Sahibzada Ajit Singh Nagar, Punjab 160055",
  ]
    .filter(Boolean)
    .join("\n");

  const html = `
  <!DOCTYPE html>
  <html>
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f9;padding:28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="640" cellspacing="0" cellpadding="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 12px 40px rgba(15,23,42,0.08);">
            <tr>
              <td style="background:linear-gradient(135deg,${accent},#134e4a);padding:28px 32px;color:#fff;">
                <div style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;opacity:0.85;font-weight:700;">We're hiring</div>
                <div style="font-size:26px;font-weight:800;line-height:1.25;margin-top:8px;">${escapeHtml(job.title)}</div>
                <div style="margin-top:10px;font-size:14px;opacity:0.95;">${escapeHtml(companyName)}${job.location ? ` · ${escapeHtml(job.location)}` : ""}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px 8px;">
                <p style="margin:0 0 14px;color:#0f172a;font-size:15px;line-height:1.6;">
                  Dear <strong>${escapeHtml(params.candidateName)}</strong>,
                </p>
                <p style="margin:0 0 18px;color:#475569;font-size:14px;line-height:1.7;">
                  ${escapeHtml(
                    params.customMessage?.trim() ||
                      "We came across your profile and believe this role could be a strong fit. Here are the details of our latest opening."
                  )}
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;">
                  <tr>
                    <td style="padding:14px 16px;width:50%;border-bottom:1px solid #e2e8f0;">
                      <div style="font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;">Department</div>
                      <div style="margin-top:4px;color:#0f172a;font-size:14px;font-weight:600;">${escapeHtml(job.department || "General")}</div>
                    </td>
                    <td style="padding:14px 16px;width:50%;border-bottom:1px solid #e2e8f0;border-left:1px solid #e2e8f0;">
                      <div style="font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;">Type</div>
                      <div style="margin-top:4px;color:#0f172a;font-size:14px;font-weight:600;">${escapeHtml(employmentLabel(job.employmentType))}</div>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:14px 16px;width:50%;">
                      <div style="font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;">Experience</div>
                      <div style="margin-top:4px;color:#0f172a;font-size:14px;font-weight:600;">${escapeHtml(experienceLabel(job))}</div>
                    </td>
                    <td style="padding:14px 16px;width:50%;border-left:1px solid #e2e8f0;">
                      <div style="font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;">Salary</div>
                      <div style="margin-top:4px;color:#0f172a;font-size:14px;font-weight:600;">${escapeHtml(job.salaryRange || "As per industry standards")}</div>
                    </td>
                  </tr>
                </table>

                <h3 style="margin:0 0 8px;color:#0f172a;font-size:16px;">About the role</h3>
                <p style="margin:0 0 20px;color:#475569;font-size:14px;line-height:1.7;white-space:pre-wrap;">${escapeHtml(job.description)}</p>

                ${
                  skills.length
                    ? `<h3 style="margin:0 0 8px;color:#0f172a;font-size:16px;">Key skills</h3>
                       <div style="margin:0 0 20px;">
                         ${skills
                           .map(
                             (s) =>
                               `<span style="display:inline-block;margin:0 8px 8px 0;padding:6px 10px;border-radius:999px;background:#ecfdf5;color:${accent};font-size:12px;font-weight:700;">${escapeHtml(s)}</span>`
                           )
                           .join("")}
                       </div>`
                    : ""
                }

                ${
                  responsibilities.length
                    ? `<h3 style="margin:0 0 8px;color:#0f172a;font-size:16px;">Responsibilities</h3>
                       <div style="margin:0 0 20px;">${listHtml(responsibilities, accent)}</div>`
                    : ""
                }

                ${
                  requirements.length
                    ? `<h3 style="margin:0 0 8px;color:#0f172a;font-size:16px;">Requirements</h3>
                       <div style="margin:0 0 20px;">${listHtml(requirements, accent)}</div>`
                    : ""
                }

                ${
                  benefits.length
                    ? `<h3 style="margin:0 0 8px;color:#0f172a;font-size:16px;">Benefits</h3>
                       <div style="margin:0 0 20px;">${listHtml(benefits, accent)}</div>`
                    : ""
                }

                <div style="margin:24px 0 8px;text-align:center;">
                  <a href="${escapeHtml(applyUrl)}" style="display:inline-block;background:${accent};color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:999px;">
                    View / Apply Now
                  </a>
                </div>
                ${
                  applyEmail
                    ? `<p style="margin:0 0 8px;text-align:center;color:#64748b;font-size:13px;">Or reply to <a href="mailto:${escapeHtml(applyEmail)}" style="color:${accent};font-weight:600;">${escapeHtml(applyEmail)}</a></p>`
                    : ""
                }
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px 28px;border-top:1px solid #e2e8f0;">
                <p style="margin:0 0 12px;color:#64748b;font-size:13px;line-height:1.6;">
                  Warm regards,<br/>
                  <strong style="color:#0f172a;">${escapeHtml(companyName)} Talent Team</strong>
                  ${company.company_phone ? `<br/>${escapeHtml(company.company_phone)}` : ""}
                </p>
                <p style="margin:0;padding-top:12px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;line-height:1.55;">
                  <strong style="color:#0f172a;">Office address</strong><br/>
                  TDI South Ex II, SCO 421-422, Sector 117,<br/>
                  Sahibzada Ajit Singh Nagar, Punjab 160055
                </p>
              </td>
            </tr>
          </table>
          <div style="max-width:640px;margin:14px auto 0;color:#94a3b8;font-size:11px;text-align:center;line-height:1.5;">
            TDI South Ex II, SCO 421-422, Sector 117, Sahibzada Ajit Singh Nagar, Punjab 160055<br/>
            You are receiving this because you are in our recruitment talent pool.
          </div>
        </td>
      </tr>
    </table>
  </body>
  </html>`;

  return { subject, text, html };
}
