import {
  markDriveSyncFailed,
  markDriveSyncRunning,
  shouldAutoSyncNow,
  syncGoogleDriveResumes,
} from "@/lib/google-drive-sync";

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

/**
 * In-process background poller while the Next.js server is up.
 * Pair with `scripts/google-drive-sync-worker.ts` (Task Scheduler) for sync when the UI is closed.
 */
export function startGoogleDriveScheduler() {
  if (typeof window !== "undefined") return;
  if (timer) return;

  const tick = async () => {
    if (running) return;
    try {
      const due = await shouldAutoSyncNow();
      if (!due) return;
      running = true;
      await markDriveSyncRunning();
      await syncGoogleDriveResumes({ force: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Background Drive sync failed";
      console.error("[google-drive-scheduler]", message);
      await markDriveSyncFailed(message).catch(() => undefined);
    } finally {
      running = false;
    }
  };

  // First check after boot, then every minute (interval gate is inside shouldAutoSyncNow).
  void tick();
  timer = setInterval(() => void tick(), 60_000);
  if (typeof timer === "object" && "unref" in timer) {
    try {
      (timer as NodeJS.Timeout).unref();
    } catch {
      /* ignore */
    }
  }
}

export function stopGoogleDriveScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
