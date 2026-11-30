import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { prisma } from "./prisma";
import { getCompanySettings } from "./settings";

export type SmtpConfig = {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
};

const SMTP_SETTING_KEY = "smtp_config";

function envSmtpDefaults(): SmtpConfig {
  const port = Number(process.env.SMTP_PORT || 587);
  return {
    enabled: String(process.env.SMTP_ENABLED || "").toLowerCase() === "true" || Boolean(process.env.SMTP_HOST),
    host: process.env.SMTP_HOST || "",
    port: Number.isFinite(port) ? port : 587,
    secure: String(process.env.SMTP_SECURE || "").toLowerCase() === "true" || port === 465,
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
    fromName: process.env.SMTP_FROM_NAME || process.env.NEXT_PUBLIC_APP_NAME || "HR Management",
    fromEmail: process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER || "",
  };
}

function unwrapSetting(value: unknown): Partial<SmtpConfig> {
  if (!value || typeof value !== "object") return {};
  if ("value" in (value as object)) {
    const inner = (value as { value: unknown }).value;
    if (inner && typeof inner === "object") return inner as Partial<SmtpConfig>;
  }
  return value as Partial<SmtpConfig>;
}

export async function getSmtpConfig(): Promise<SmtpConfig> {
  const defaults = envSmtpDefaults();
  const row = await prisma.companySetting.findUnique({ where: { key: SMTP_SETTING_KEY } });
  if (!row) return defaults;

  const stored = unwrapSetting(row.value);
  return {
    enabled: stored.enabled ?? defaults.enabled,
    host: stored.host || defaults.host,
    port: Number(stored.port || defaults.port) || 587,
    secure: stored.secure ?? defaults.secure,
    user: stored.user || defaults.user,
    // Keep existing password if UI sends blank
    pass: stored.pass || defaults.pass,
    fromName: stored.fromName || defaults.fromName,
    fromEmail: stored.fromEmail || defaults.fromEmail,
  };
}

export async function saveSmtpConfig(input: Partial<SmtpConfig> & { pass?: string }) {
  const current = await getSmtpConfig();
  const next: SmtpConfig = {
    enabled: input.enabled ?? current.enabled,
    host: (input.host ?? current.host).trim(),
    port: Number(input.port ?? current.port) || 587,
    secure: input.secure ?? current.secure,
    user: (input.user ?? current.user).trim(),
    pass: input.pass && input.pass.trim() ? input.pass.trim() : current.pass,
    fromName: (input.fromName ?? current.fromName).trim(),
    fromEmail: (input.fromEmail ?? current.fromEmail).trim(),
  };

  await prisma.companySetting.upsert({
    where: { key: SMTP_SETTING_KEY },
    create: { key: SMTP_SETTING_KEY, value: next as object },
    update: { value: next as object },
  });

  return next;
}

export function smtpPublicView(config: SmtpConfig) {
  return {
    enabled: config.enabled,
    host: config.host,
    port: config.port,
    secure: config.secure,
    user: config.user,
    fromName: config.fromName,
    fromEmail: config.fromEmail,
    configured: Boolean(config.host && config.fromEmail),
    hasPassword: Boolean(config.pass),
  };
}

function createTransport(config: SmtpConfig): Transporter {
  if (!config.host) {
    throw new Error("SMTP host is not configured");
  }
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user
      ? {
          user: config.user,
          pass: config.pass,
        }
      : undefined,
  });
}

export type SendMailOptions = {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
  attachments?: Array<{
    filename: string;
    content: Buffer | string;
    contentType?: string;
  }>;
};

export async function sendMail(options: SendMailOptions) {
  const config = await getSmtpConfig();
  if (!config.enabled) {
    throw new Error("SMTP is disabled. Enable it under Settings → Email / SMTP.");
  }
  if (!config.host || !config.fromEmail) {
    throw new Error("SMTP is not fully configured. Set host and from email.");
  }

  const transporter = createTransport(config);
  const info = await transporter.sendMail({
    from: `"${config.fromName}" <${config.fromEmail}>`,
    to: Array.isArray(options.to) ? options.to.join(", ") : options.to,
    subject: options.subject,
    text: options.text,
    html: options.html,
    attachments: options.attachments,
  });

  return {
    messageId: info.messageId,
    accepted: info.accepted,
    rejected: info.rejected,
  };
}

export async function verifySmtpConnection(config?: SmtpConfig) {
  const cfg = config || (await getSmtpConfig());
  if (!cfg.host) throw new Error("SMTP host is required");
  const transporter = createTransport(cfg);
  await transporter.verify();
  return true;
}

export async function buildDocumentEmailBody(params: {
  employeeName: string;
  documentTitle: string;
  documentCode: string;
}) {
  const company = await getCompanySettings();
  const companyName = company.company_name || "HR Department";
  return {
    subject: `${params.documentTitle} — ${companyName}`,
    text: [
      `Dear ${params.employeeName},`,
      "",
      `Please find attached your ${params.documentTitle} (${params.documentCode}).`,
      "",
      "This document was generated by the HR Management System.",
      "",
      `Regards,`,
      companyName,
    ].join("\n"),
    html: `
      <p>Dear <strong>${params.employeeName}</strong>,</p>
      <p>Please find attached your <strong>${params.documentTitle}</strong>
      (<code>${params.documentCode}</code>).</p>
      <p>This document was generated by the HR Management System.</p>
      <p>Regards,<br/>${companyName}</p>
    `,
  };
}
