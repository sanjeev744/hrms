import { withAuth, jsonOk } from "@/lib/api";
import { getUpcomingCelebrations, runCelebrationScheduler } from "@/lib/celebrations";

export async function GET(request: Request) {
  return withAuth(async () => {
    await runCelebrationScheduler(false).catch(() => undefined);
    const days = Math.min(30, Math.max(1, Number(new URL(request.url).searchParams.get("days") || 7)));
    const items = await getUpcomingCelebrations(days);
    return jsonOk({ items });
  });
}
