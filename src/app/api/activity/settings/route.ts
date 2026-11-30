import { z } from "zod";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import {
  getActivityMonitoringSettings,
  setActivityMonitoringSetting,
  DEFAULT_ACTIVITY_SETTINGS,
} from "@/lib/activity-monitoring";

const updateSchema = z.object({
  intervalMinutes: z.number().int().min(1).max(60).optional(),
  idleThresholdSeconds: z.number().int().min(15).max(600).optional(),
  clickNorm: z.number().int().min(1).optional(),
  keyNorm: z.number().int().min(1).optional(),
  moveNorm: z.number().int().min(1).optional(),
  activeWeight: z.number().min(0).max(100).optional(),
  interactionWeight: z.number().min(0).max(100).optional(),
  screenshotEnabled: z.boolean().optional(),
  retentionDays: z.number().int().min(7).max(3650).optional(),
  trackingScope: z.enum(["BROWSER_TAB", "SCREEN_SHARE"]).optional(),
  disclosureText: z.string().min(20).optional(),
});

export async function GET() {
  return withAuth(async () => {
    const settings = await getActivityMonitoringSettings();
    return jsonOk({
      ...settings,
      formula:
        "activityPercent = ((activeSeconds/intervalSeconds)*activeWeight + interactionScore*interactionWeight) / (activeWeight+interactionWeight) * 100; interactionScore = avg(min(1, clicks/clickNorm), min(1, keys/keyNorm), min(1, moves/moveNorm))",
      defaults: DEFAULT_ACTIVITY_SETTINGS,
    });
  });
}

export async function PUT(request: Request) {
  return withAuth(async ({ user }) => {
    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid settings", 400, parsed.error.flatten());

    for (const [key, value] of Object.entries(parsed.data)) {
      if (value !== undefined) await setActivityMonitoringSetting(key, value);
    }

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_ACTIVITY_SETTINGS",
      entityType: "ActivityMonitoringSetting",
      details: parsed.data,
      ipAddress: getClientIp(request),
    });

    return jsonOk(await getActivityMonitoringSettings());
  }, ["SUPER_ADMIN"]);
}
