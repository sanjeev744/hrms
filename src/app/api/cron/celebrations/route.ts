import { NextResponse } from "next/server";
import { runCelebrationScheduler } from "@/lib/celebrations";
import { withAuth, jsonOk, jsonError } from "@/lib/api";

/** Internal/manual trigger for birthday & anniversary notifications. */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET || "";
  const headerSecret = request.headers.get("x-cron-secret") || "";
  const { searchParams } = new URL(request.url);
  const force = searchParams.get("force") === "1";

  if (secret && headerSecret === secret) {
    try {
      const result = await runCelebrationScheduler(force);
      return NextResponse.json({ success: true, data: result });
    } catch (error) {
      console.error(error);
      return NextResponse.json({ success: false, error: "Scheduler failed" }, { status: 500 });
    }
  }

  return withAuth(async ({ user }) => {
    if (user.role !== "SUPER_ADMIN" && user.role !== "HR_MANAGER") {
      return jsonError("Forbidden", 403);
    }
    const result = await runCelebrationScheduler(true);
    return jsonOk(result);
  });
}

export async function GET(request: Request) {
  return POST(request);
}
