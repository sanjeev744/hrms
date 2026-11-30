import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import {
  CONSENT_VERSION,
  getActivityMonitoringSettings,
  getLatestConsent,
} from "@/lib/activity-monitoring";

const consentSchema = z.object({
  activityConsent: z.boolean(),
  screenshotConsent: z.boolean(),
  disclosureAccepted: z.literal(true),
});

export async function GET() {
  return withAuth(async ({ user }) => {
    if (!user.employeeId) return jsonError("No employee profile", 400);
    const [settings, consent] = await Promise.all([
      getActivityMonitoringSettings(),
      getLatestConsent(user.employeeId),
    ]);
    return jsonOk({
      consentVersion: CONSENT_VERSION,
      disclosureText: settings.disclosureText,
      consent,
      canTrack: Boolean(consent?.activityConsent && consent?.disclosureAccepted),
      canScreenshot: Boolean(consent?.screenshotConsent),
    });
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!user.employeeId) return jsonError("No employee profile", 400);
    const parsed = consentSchema.safeParse(await request.json());
    if (!parsed.success) {
      return jsonError("You must accept the monitoring disclosure to continue", 400);
    }
    if (!parsed.data.activityConsent) {
      return jsonError("Activity consent is required to start work tracking", 400);
    }

    const existing = await getLatestConsent(user.employeeId);
    if (existing) {
      await prisma.employeeMonitoringConsent.update({
        where: { id: existing.id },
        data: { revokedAt: new Date() },
      });
    }

    const consent = await prisma.employeeMonitoringConsent.create({
      data: {
        employeeId: user.employeeId,
        consentVersion: CONSENT_VERSION,
        activityConsent: parsed.data.activityConsent,
        screenshotConsent: parsed.data.screenshotConsent,
        disclosureAccepted: true,
        consentedAt: new Date(),
        ipAddress: getClientIp(request),
        userAgent: request.headers.get("user-agent")?.slice(0, 500) || null,
      },
    });

    return jsonOk(consent, 201);
  });
}
