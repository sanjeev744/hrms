import { z } from "zod";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { createAuditLog } from "@/lib/audit";
import {
  extractDriveId,
  getGoogleDriveConfig,
  googleDrivePublicView,
  saveGoogleDriveConfig,
} from "@/lib/google-drive";
import { getGoogleDriveSyncStats } from "@/lib/google-drive-sync";

const saveSchema = z.object({
  enabled: z.boolean().optional(),
  clientId: z.string().optional(),
  clientSecret: z.string().optional(),
  redirectUri: z.string().optional(),
  apiKey: z.string().optional(),
  folderId: z.string().optional(),
  folderUrl: z.string().optional(),
  autoSync: z.boolean().optional(),
  syncIntervalMinutes: z.number().int().min(5).max(1440).optional(),
  disconnect: z.boolean().optional(),
});

export async function GET(request: Request) {
  return withAuth(async () => {
    const { searchParams } = new URL(request.url);
    if (searchParams.get("stats") === "1") {
      return jsonOk(await getGoogleDriveSyncStats());
    }
    const config = await getGoogleDriveConfig();
    return jsonOk(googleDrivePublicView(config));
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function PUT(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = saveSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid Google Drive settings", 400, parsed.error.flatten());
    }

    const data = parsed.data;
    const isSuperAdmin = user.role === "SUPER_ADMIN";

    // HR may update folder + sync options; OAuth secrets remain Super Admin only.
    if (!isSuperAdmin) {
      if (data.clientId || data.clientSecret || data.redirectUri || data.apiKey || data.disconnect) {
        return jsonError(
          "Only Super Admin can change OAuth credentials or disconnect Drive.",
          403
        );
      }
    }

    let folderId = data.folderId;
    const folderUrl = data.folderUrl;
    if (folderUrl) {
      folderId = extractDriveId(folderUrl) || folderId || "";
    } else if (folderId) {
      folderId = extractDriveId(folderId) || folderId;
    }

    const saved = await saveGoogleDriveConfig({
      enabled: data.enabled,
      clientId: isSuperAdmin ? data.clientId : undefined,
      clientSecret: isSuperAdmin ? data.clientSecret : undefined,
      redirectUri: isSuperAdmin ? data.redirectUri : undefined,
      apiKey: isSuperAdmin ? data.apiKey : undefined,
      folderId,
      folderUrl,
      autoSync: data.autoSync,
      syncIntervalMinutes: data.syncIntervalMinutes,
      clearTokens: isSuperAdmin && data.disconnect === true,
    });

    await createAuditLog({
      userId: user.id,
      action: data.disconnect ? "DISCONNECT_GOOGLE_DRIVE" : "UPDATE_GOOGLE_DRIVE_SETTINGS",
      entityType: "CompanySetting",
      entityId: "google_drive_config",
      details: {
        enabled: saved.enabled,
        folderId: saved.folderId,
        folderUrl: saved.folderUrl,
        autoSync: saved.autoSync,
        connected: Boolean(saved.refreshToken || saved.accessToken),
      },
      ipAddress: getClientIp(request),
    });

    return jsonOk(await getGoogleDriveSyncStats());
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
