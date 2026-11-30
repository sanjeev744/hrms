import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { getUploadRoot } from "@/lib/files";
import { isHrOrAdmin } from "@/lib/permissions";
import { dateInputValue } from "@/lib/utils";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    const { searchParams } = new URL(request.url);
    const employeeIdParam = searchParams.get("employeeId");
    const date = searchParams.get("date");
    const sessionId = searchParams.get("sessionId");

    let employeeId = user.employeeId || undefined;
    if (isHrOrAdmin(user) && employeeIdParam) {
      employeeId = Number(employeeIdParam);
    }
    if (!employeeId) return jsonError("Employee required", 400);

    if (!isHrOrAdmin(user) && user.employeeId !== employeeId) {
      return jsonError("Forbidden", 403);
    }

    const where: Record<string, unknown> = {
      employeeId,
      deletedAt: null,
      ...(sessionId ? { workSessionId: Number(sessionId) } : {}),
    };

    if (date) {
      const start = new Date(`${date}T00:00:00.000Z`);
      const end = new Date(`${date}T23:59:59.999Z`);
      where.capturedAt = { gte: start, lte: end };
    }

    const items = await prisma.employeeActivityScreenshot.findMany({
      where,
      orderBy: { capturedAt: "desc" },
      take: 200,
    });

    return jsonOk({
      items: items.map((item) => ({
        ...item,
        url: `/api/files/${item.filePath}`,
      })),
    });
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!user.employeeId) return jsonError("No employee profile", 400);

    const form = await request.formData();
    const file = form.get("screenshot");
    const workSessionId = Number(form.get("workSessionId"));
    const capturedAtRaw = String(form.get("capturedAt") || "");
    const source = String(form.get("source") || "BROWSER_SCREEN_SHARE");

    if (!(file instanceof File) || file.size <= 0) {
      return jsonError("Screenshot file required", 400);
    }
    if (!workSessionId) return jsonError("workSessionId required", 400);
    if (file.size > 8 * 1024 * 1024) return jsonError("Screenshot too large (max 8MB)", 400);

    const session = await prisma.employeeWorkSession.findFirst({
      where: {
        id: workSessionId,
        employeeId: user.employeeId,
        endedAt: null,
      },
    });
    if (!session) return jsonError("Active work session not found", 404);
    if (!session.screenshotConsent) {
      return jsonError("Screenshot consent not granted for this session", 400);
    }

    const capturedAt = capturedAtRaw ? new Date(capturedAtRaw) : new Date();
    const day = dateInputValue(capturedAt);
    const folder = path.join("employees", String(user.employeeId), "activity-screenshots", day);
    const dir = path.join(getUploadRoot(), folder);
    await mkdir(dir, { recursive: true });

    const ext = file.type.includes("jpeg") || file.type.includes("jpg") ? ".jpg" : ".png";
    const fileName = `${Date.now()}-${randomUUID()}${ext}`;
    const relativePath = `${folder}/${fileName}`.replace(/\\/g, "/");
    const buffer = Buffer.from(await file.arrayBuffer());
    await writeFile(path.join(getUploadRoot(), relativePath), buffer);

    const shot = await prisma.employeeActivityScreenshot.create({
      data: {
        employeeId: user.employeeId,
        workSessionId: session.id,
        capturedAt,
        fileName,
        filePath: relativePath,
        fileType: file.type || "image/png",
        fileSize: buffer.length,
        source,
      },
    });

    return jsonOk({ ...shot, url: `/api/files/${shot.filePath}` }, 201);
  });
}
