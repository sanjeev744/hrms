import { NextResponse } from "next/server";
import { getSession, requireRole, requireSession } from "./session";
import type { SessionUser } from "./session-options";

export function jsonOk<T>(data: T, status = 200) {
  return NextResponse.json({ success: true, data }, { status });
}

export function jsonError(message: string, status = 400, details?: unknown) {
  return NextResponse.json({ success: false, error: message, details }, { status });
}

export async function withAuth(
  handler: (ctx: { user: SessionUser }) => Promise<Response>,
  roles?: SessionUser["role"][]
) {
  try {
    const session = roles?.length ? await requireRole(roles) : await requireSession();
    return await handler({ user: session.user! });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error";
    if (message === "UNAUTHORIZED") return jsonError("Unauthorized", 401);
    if (message === "FORBIDDEN") return jsonError("Forbidden", 403);
    console.error(error);
    return jsonError(message === "Error" ? "Internal server error" : message, 500);
  }
}

export function getClientIp(request: Request) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}
