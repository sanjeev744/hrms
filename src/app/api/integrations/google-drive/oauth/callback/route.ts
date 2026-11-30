import { NextResponse } from "next/server";
import { exchangeGoogleOAuthCode } from "@/lib/google-drive";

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
  const appUrl = resolveAppOrigin(request);
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const error = searchParams.get("error");

  if (error) {
    return NextResponse.redirect(
      `${appUrl}/settings?tab=googleDrive&drive_error=${encodeURIComponent(error)}`
    );
  }
  if (!code) {
    return NextResponse.redirect(
      `${appUrl}/settings?tab=googleDrive&drive_error=${encodeURIComponent("Missing OAuth code")}`
    );
  }

  try {
    // Exchange must use the same redirect URI that started the OAuth flow
    await exchangeGoogleOAuthCode(code, `${appUrl}/api/integrations/google-drive/oauth/callback`);
    return NextResponse.redirect(`${appUrl}/settings?tab=googleDrive&drive_connected=1`);
  } catch (err) {
    const message = err instanceof Error ? err.message : "OAuth failed";
    return NextResponse.redirect(
      `${appUrl}/settings?tab=googleDrive&drive_error=${encodeURIComponent(message)}`
    );
  }
}
