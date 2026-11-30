import { unlink } from "fs/promises";
import { prisma } from "./prisma";
import { resolveUploadPath } from "./files";
import { getActivityMonitoringSettings } from "./activity-monitoring";

/**
 * Soft-delete screenshots older than retentionDays and remove files from disk.
 * Safe to call from a cron/admin job.
 */
export async function purgeExpiredActivityScreenshots() {
  const settings = await getActivityMonitoringSettings();
  const retentionDays = Math.max(1, settings.retentionDays || 90);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - retentionDays);

  const expired = await prisma.employeeActivityScreenshot.findMany({
    where: {
      deletedAt: null,
      capturedAt: { lt: cutoff },
    },
    take: 500,
  });

  let deletedFiles = 0;
  for (const shot of expired) {
    try {
      await unlink(resolveUploadPath(shot.filePath));
      deletedFiles += 1;
    } catch {
      // File may already be gone
    }
  }

  if (expired.length) {
    await prisma.employeeActivityScreenshot.updateMany({
      where: { id: { in: expired.map((s) => s.id) } },
      data: { deletedAt: new Date() },
    });
  }

  return {
    retentionDays,
    cutoff: cutoff.toISOString(),
    markedDeleted: expired.length,
    deletedFiles,
  };
}
