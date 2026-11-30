import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import {
  getGoogleDriveConfig,
  googleDrivePublicView,
  listResumeFilesInFolder,
  saveGoogleDriveConfig,
} from "@/lib/google-drive";
import { getGoogleDriveSyncStats } from "@/lib/google-drive-sync";

/** Probe Drive folder access (OAuth or API key) and refresh connection status. */
export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    try {
      const config = await getGoogleDriveConfig();
      if (!config.folderId && !config.folderUrl) {
        return jsonError("Set a Google Drive folder link first, then Save.", 400);
      }
      if (!config.refreshToken && !config.accessToken && !config.apiKey) {
        return jsonError(
          "Add an API key or click Connect Google Drive (OAuth), then test again.",
          400
        );
      }

      const files = await listResumeFilesInFolder();
      const mode = config.refreshToken || config.accessToken ? "oauth" : "api_key";
      const message = `Connection OK (${mode}). Found ${files.length} resume file(s) in the folder.`;

      await saveGoogleDriveConfig({
        lastSyncStatus: "success",
        lastSyncMessage: message,
        lastSyncScanned: files.length,
        lastSyncErrors: [],
        enabled: true,
      });

      await createAuditLog({
        userId: user.id,
        action: "TEST_GOOGLE_DRIVE_CONNECTION",
        entityType: "CompanySetting",
        entityId: "google_drive_config",
        details: { mode, fileCount: files.length },
        ipAddress: getClientIp(request),
      });

      return jsonOk({
        ok: true,
        mode,
        fileCount: files.length,
        sample: files.slice(0, 5).map((f) => ({ id: f.id, name: f.name })),
        message,
        stats: await getGoogleDriveSyncStats(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Drive connection test failed";
      await saveGoogleDriveConfig({
        lastSyncStatus: "error",
        lastSyncMessage: message,
        lastSyncErrors: [{ fileId: "", fileName: "(connection test)", error: message }],
      }).catch(() => undefined);
      return jsonError(message, 400);
    }
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function GET() {
  return withAuth(async () => {
    const config = await getGoogleDriveConfig();
    // Clear stuck "syncing" from killed workers
    if (config.lastSyncStatus === "syncing") {
      const last = config.lastSyncAt ? Date.parse(config.lastSyncAt) : 0;
      if (!last || Date.now() - last > 2 * 60_000) {
        await saveGoogleDriveConfig({
          lastSyncStatus: "idle",
          lastSyncMessage: "Previous sync was interrupted. Click Test Connection or Sync Now.",
        });
      }
    }
    return jsonOk(googleDrivePublicView(await getGoogleDriveConfig()));
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
