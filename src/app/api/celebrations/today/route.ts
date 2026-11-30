import { withAuth, jsonOk } from "@/lib/api";
import { getTodaysBirthdays, runCelebrationScheduler } from "@/lib/celebrations";

export async function GET() {
  return withAuth(async () => {
    // Ensure daily celebration notifications exist even without external cron
    await runCelebrationScheduler(false).catch(() => undefined);
    const birthdays = await getTodaysBirthdays();
    return jsonOk({ birthdays, date: new Date().toISOString().slice(0, 10) });
  });
}
