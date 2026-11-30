import { prisma } from "./prisma";

export const CONSENT_VERSION = "v1-2026-10";

export type ActivityMonitoringSettings = {
  intervalMinutes: number;
  idleThresholdSeconds: number;
  clickNorm: number;
  keyNorm: number;
  moveNorm: number;
  activeWeight: number;
  interactionWeight: number;
  screenshotEnabled: boolean;
  retentionDays: number;
  trackingScope: "BROWSER_TAB" | "SCREEN_SHARE";
  disclosureText: string;
};

export const DEFAULT_ACTIVITY_SETTINGS: ActivityMonitoringSettings = {
  intervalMinutes: 10,
  idleThresholdSeconds: 60,
  clickNorm: 40,
  keyNorm: 60,
  moveNorm: 120,
  activeWeight: 70,
  interactionWeight: 30,
  screenshotEnabled: true,
  retentionDays: 90,
  trackingScope: "BROWSER_TAB",
  disclosureText:
    "This HRMS can track activity only during an authorized work session you start. Browser tracking is limited to this application tab unless you grant screen-sharing permission for screenshots. We count mouse clicks, keyboard interactions, and movement — we never record typed characters, passwords, or clipboard content. Screenshots are stored securely, visible to you and authorized HR/admins, and retained per company policy.",
};

function unwrap(value: unknown): unknown {
  if (value && typeof value === "object" && "value" in (value as object)) {
    return (value as { value: unknown }).value;
  }
  return value;
}

export async function getActivityMonitoringSettings(): Promise<ActivityMonitoringSettings> {
  const rows = await prisma.activityMonitoringSetting.findMany();
  const result = { ...DEFAULT_ACTIVITY_SETTINGS };
  for (const row of rows) {
    const key = row.key as keyof ActivityMonitoringSettings;
    if (!(key in result)) continue;
    const raw = unwrap(row.value);
    if (typeof result[key] === "number") {
      (result as Record<string, unknown>)[key] = Number(raw);
    } else if (typeof result[key] === "boolean") {
      (result as Record<string, unknown>)[key] = Boolean(raw);
    } else {
      (result as Record<string, unknown>)[key] = String(raw ?? "");
    }
  }
  return result;
}

export async function setActivityMonitoringSetting(key: string, value: unknown) {
  return prisma.activityMonitoringSetting.upsert({
    where: { key },
    create: { key, value: value as object },
    update: { value: value as object },
  });
}

/**
 * Activity % formula (documented & configurable):
 * activityPercent = clamp(0..100,
 *   (activeSeconds / intervalSeconds) * activeWeight
 * + interactionScore * interactionWeight
 * )
 * interactionScore = average of capped ratios:
 *   clicks/clickNorm, keys/keyNorm, moves/moveNorm (each capped at 1)
 *
 * Mouse/keyboard counts indicate interaction only — not productivity proof.
 */
export function calculateActivityPercent(input: {
  intervalSeconds: number;
  activeSeconds: number;
  mouseClickCount: number;
  keyboardCount: number;
  mouseMoveCount: number;
  settings: ActivityMonitoringSettings;
}) {
  const total = Math.max(1, input.intervalSeconds);
  const activeRatio = Math.max(0, Math.min(1, input.activeSeconds / total));
  const clickScore = Math.min(1, input.mouseClickCount / Math.max(1, input.settings.clickNorm));
  const keyScore = Math.min(1, input.keyboardCount / Math.max(1, input.settings.keyNorm));
  const moveScore = Math.min(1, input.mouseMoveCount / Math.max(1, input.settings.moveNorm));
  const interactionScore = (clickScore + keyScore + moveScore) / 3;
  const weightSum = Math.max(1, input.settings.activeWeight + input.settings.interactionWeight);
  const percent =
    (activeRatio * input.settings.activeWeight + interactionScore * input.settings.interactionWeight) /
    weightSum *
    100;
  return Math.round(Math.max(0, Math.min(100, percent)) * 100) / 100;
}

export async function getLatestConsent(employeeId: number) {
  return prisma.employeeMonitoringConsent.findFirst({
    where: { employeeId, revokedAt: null, consentVersion: CONSENT_VERSION },
    orderBy: { id: "desc" },
  });
}

export async function getActiveWorkSession(employeeId: number) {
  return prisma.employeeWorkSession.findFirst({
    where: { employeeId, status: { in: ["ACTIVE", "PAUSED"] }, endedAt: null },
    orderBy: { id: "desc" },
  });
}

export { formatDuration } from "./utils";
