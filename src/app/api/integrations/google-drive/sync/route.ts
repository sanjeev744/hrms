import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import {
  getGoogleDriveSyncStats,
  markDriveSyncFailed,
  markDriveSyncRunning,
  shouldAutoSyncNow,
  syncGoogleDriveResumes,
} from "@/lib/google-drive-sync";
import { getGoogleDriveConfig } from "@/lib/google-drive";

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    try {
      const body = await request.json().catch(() => ({}));
      const folderId =
        typeof (body as { folderId?: string }).folderId === "string"
          ? (body as { folderId: string }).folderId
          : undefined;
      const force = (body as { force?: boolean }).force === true;

      if (!force) {
        const config = await getGoogleDriveConfig();
        if (!config.enabled || !config.autoSync) {
          return jsonOk({
            scanned: 0,
            imported: 0,
            skipped: 0,
            duplicates: 0,
            errors: [],
            lastSyncAt: config.lastSyncAt,
            deferred: true,
            stats: await getGoogleDriveSyncStats(),
          });
        }
        const due = await shouldAutoSyncNow();
        if (!due) {
          return jsonOk({
            scanned: 0,
            imported: 0,
            skipped: 0,
            duplicates: 0,
            errors: [],
            lastSyncAt: config.lastSyncAt,
            deferred: true,
            stats: await getGoogleDriveSyncStats(),
          });
        }
      }

      await markDriveSyncRunning();
      const result = await syncGoogleDriveResumes({ folderId, force: true });

      await createAuditLog({
        userId: user.id,
        action: "SYNC_GOOGLE_DRIVE_RESUMES",
        entityType: "Candidate",
        entityId: "google_drive_sync",
        details: {
          scanned: result.scanned,
          imported: result.imported,
          skipped: result.skipped,
          duplicates: result.duplicates,
          errorCount: result.errors.length,
          force,
        },
        ipAddress: getClientIp(request),
      });

      return jsonOk({ ...result, stats: await getGoogleDriveSyncStats() });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Google Drive sync failed";
      await markDriveSyncFailed(message).catch(() => undefined);
      return jsonError(message, 400);
    }
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
