/**
 * Standalone Google Drive resume sync worker.
 * Runs without the browser UI — schedule via Windows Task Scheduler / cron.
 *
 * Usage:
 *   npx tsx scripts/google-drive-sync-worker.ts
 *   npx tsx scripts/google-drive-sync-worker.ts --force
 *
 * Env: DATABASE_URL (or DB_*), GOOGLE_DRIVE_* as needed. Tokens are read from CompanySetting.
 */
import {
  markDriveSyncFailed,
  markDriveSyncRunning,
  shouldAutoSyncNow,
  syncGoogleDriveResumes,
} from "../src/lib/google-drive-sync";

async function main() {
  const force = process.argv.includes("--force");
  if (!force) {
    const due = await shouldAutoSyncNow();
    if (!due) {
      console.log(JSON.stringify({ skipped: true, reason: "Not due yet" }));
      return;
    }
  }

  await markDriveSyncRunning();
  try {
    const result = await syncGoogleDriveResumes({ force: true });
    console.log(JSON.stringify({ success: true, ...result }, null, 2));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sync failed";
    await markDriveSyncFailed(message);
    console.error(message);
    process.exitCode = 1;
  }
}

void main();
