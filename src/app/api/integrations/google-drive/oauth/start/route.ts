import { withAuth, jsonOk, jsonError } from "@/lib/api";
import {
  getGoogleDriveConfig,
  getGoogleOAuthAuthUrl,
  saveGoogleDriveConfig,
} from "@/lib/google-drive";

function resolveAppOrigin(request: Request): string {
  const envUrl = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const host = forwardedHost || request.headers.get("host");
  if (host) {
    const isLocal = host.includes("localhost") || host.startsWith("127.");
    const proto = isLocal ? "http" : forwardedProto || "https";
    return `${proto}://${host}`.replace(/\/$/, "");
  }
  if (envUrl) return envUrl;
  try {
    return new URL(request.url).origin;
  } catch {
    return "http://localhost:3000";
  }
}

export async function GET(request: Request) {
  return withAuth(async () => {
    try {
      const config = await getGoogleDriveConfig();
      if (!config.clientId || !config.clientSecret) {
        return jsonError(
          "Configure Google Client ID and Client Secret first (Settings → Google Drive).",
          400
        );
      }
      if (/^AIza/i.test(config.clientId) || !/\.apps\.googleusercontent\.com$/i.test(config.clientId)) {
        return jsonError(
          "OAuth Client ID looks invalid (it should end with .apps.googleusercontent.com, not start with AIza). Put the API key in the API key field and the OAuth client ID in Client ID, then Save.",
          400
        );
      }

      // Always align redirect URI with the host the user is actually on
      // (fixes production Connect when APP_URL / saved URI still points at localhost).
      const origin = resolveAppOrigin(request);
      const redirectUri = `${origin}/api/integrations/google-drive/oauth/callback`;
      if (config.redirectUri !== redirectUri) {
        await saveGoogleDriveConfig({ redirectUri });
      }

      const authUrl = getGoogleOAuthAuthUrl({ ...config, redirectUri }, "hr_drive_connect");
      return jsonOk({ authUrl, redirectUri });
    } catch (err) {
      return jsonError(err instanceof Error ? err.message : "OAuth start failed", 400);
    }
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
