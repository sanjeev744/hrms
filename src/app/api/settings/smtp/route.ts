import { z } from "zod";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import {
  getSmtpConfig,
  saveSmtpConfig,
  smtpPublicView,
  verifySmtpConnection,
  sendMail,
} from "@/lib/mail";

const saveSchema = z.object({
  enabled: z.boolean().optional(),
  host: z.string().optional(),
  port: z.number().int().min(1).max(65535).optional(),
  secure: z.boolean().optional(),
  user: z.string().optional(),
  pass: z.string().optional(),
  fromName: z.string().optional(),
  fromEmail: z.string().email().optional().or(z.literal("")),
});

export async function GET() {
  return withAuth(async () => {
    const config = await getSmtpConfig();
    return jsonOk(smtpPublicView(config));
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function PUT(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = saveSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid SMTP settings", 400, parsed.error.flatten());
    }

    const saved = await saveSmtpConfig(parsed.data);
    await createAuditLog({
      userId: user.id,
      action: "UPDATE_SMTP_SETTINGS",
      entityType: "CompanySetting",
      entityId: "smtp_config",
      details: {
        enabled: saved.enabled,
        host: saved.host,
        port: saved.port,
        secure: saved.secure,
        user: saved.user,
        fromName: saved.fromName,
        fromEmail: saved.fromEmail,
        passwordUpdated: Boolean(parsed.data.pass && parsed.data.pass.trim()),
      },
      ipAddress: getClientIp(request),
    });

    return jsonOk(smtpPublicView(saved));
  }, ["SUPER_ADMIN"]);
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json().catch(() => ({}));
    const action = String((body as { action?: string }).action || "test");

    if (action === "test") {
      try {
        await verifySmtpConnection();
        const config = await getSmtpConfig();
        const testTo =
          String((body as { to?: string }).to || "").trim() ||
          config.fromEmail ||
          user.email;

        if (!testTo) {
          return jsonError("No test recipient email available", 400);
        }

        await sendMail({
          to: testTo,
          subject: "HR Management SMTP test",
          text: "This is a test email from the HR Management System. SMTP is working.",
          html: "<p>This is a test email from the HR Management System. <strong>SMTP is working.</strong></p>",
        });

        await createAuditLog({
          userId: user.id,
          action: "SMTP_TEST",
          entityType: "CompanySetting",
          entityId: "smtp_config",
          details: { to: testTo },
          ipAddress: getClientIp(request),
        });

        return jsonOk({ ok: true, message: `Test email sent to ${testTo}` });
      } catch (err) {
        const message = err instanceof Error ? err.message : "SMTP test failed";
        return jsonError(message, 400);
      }
    }

    return jsonError("Unknown action", 400);
  }, ["SUPER_ADMIN"]);
}
