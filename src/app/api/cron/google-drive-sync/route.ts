import { NextResponse } from "next/server";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import {
  markDriveSyncFailed,
  markDriveSyncRunning,
  shouldAutoSyncNow,
  syncGoogleDriveResumes,
} from "@/lib/google-drive-sync";

/** Background / cron trigger for Google Drive folder resume sync. */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET || "";
  const headerSecret = request.headers.get("x-cron-secret") || "";
  const { searchParams } = new URL(request.url);
  const force = searchParams.get("force") === "1";

  const run = async () => {
    if (!force) {
      const due = await shouldAutoSyncNow();
      if (!due) {
        return { skipped: true as const, reason: "Not due yet" };
      }
    }
    await markDriveSyncRunning();
    try {
      return await syncGoogleDriveResumes({ force: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Sync failed";
      await markDriveSyncFailed(message);
      throw err;
    }
  };

  if (secret && headerSecret === secret) {
    try {
      const result = await run();
      return NextResponse.json({ success: true, data: result });
    } catch (error) {
      console.error(error);
      return NextResponse.json(
        { success: false, error: error instanceof Error ? error.message : "Sync failed" },
        { status: 500 }
      );
    }
  }

  return withAuth(async ({ user }) => {
    if (user.role !== "SUPER_ADMIN" && user.role !== "HR_MANAGER") {
      return jsonError("Forbidden", 403);
    }
    try {
      const result = await run();
      return jsonOk(result);
    } catch (err) {
      return jsonError(err instanceof Error ? err.message : "Sync failed", 400);
    }
  });
}

export async function GET(request: Request) {
  return POST(request);
}
