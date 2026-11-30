export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startGoogleDriveScheduler } = await import("@/lib/google-drive-scheduler");
    startGoogleDriveScheduler();
  }
}
