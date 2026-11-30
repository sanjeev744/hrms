import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import {
  calculateActivityPercent,
  getActivityMonitoringSettings,
} from "@/lib/activity-monitoring";

const intervalSchema = z.object({
  workSessionId: z.number().int(),
  intervalStart: z.string(),
  intervalEnd: z.string(),
  mouseClickCount: z.number().int().min(0),
  keyboardCount: z.number().int().min(0),
  mouseMoveCount: z.number().int().min(0),
  activeSeconds: z.number().int().min(0),
  idleSeconds: z.number().int().min(0),
  isPaused: z.boolean().optional().default(false),
  trackingScope: z.enum(["BROWSER_TAB", "SCREEN_SHARE"]).optional(),
  screenshotId: z.number().int().optional().nullable(),
  idleSegments: z
    .array(
      z.object({
        idleStartedAt: z.string(),
        idleEndedAt: z.string().optional().nullable(),
        idleSeconds: z.number().int().min(0),
        reason: z.string().optional().nullable(),
      })
    )
    .optional()
    .default([]),
});

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!user.employeeId) return jsonError("No employee profile", 400);
    const parsed = intervalSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid interval payload", 400, parsed.error.flatten());

    const data = parsed.data;
    const session = await prisma.employeeWorkSession.findFirst({
      where: {
        id: data.workSessionId,
        employeeId: user.employeeId,
        endedAt: null,
      },
    });
    if (!session) return jsonError("Active work session not found", 404);

    const settings = await getActivityMonitoringSettings();
    const start = new Date(data.intervalStart);
    const end = new Date(data.intervalEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return jsonError("Invalid interval timestamps", 400);
    }

    const intervalSeconds = Math.max(1, Math.round((end.getTime() - start.getTime()) / 1000));
    const activeSeconds = Math.min(intervalSeconds, data.activeSeconds);
    const idleSeconds = Math.max(0, Math.min(intervalSeconds, data.idleSeconds));
    const activityPercent = calculateActivityPercent({
      intervalSeconds,
      activeSeconds,
      mouseClickCount: data.mouseClickCount,
      keyboardCount: data.keyboardCount,
      mouseMoveCount: data.mouseMoveCount,
      settings,
    });

    const log = await prisma.employeeActivityLog.create({
      data: {
        employeeId: user.employeeId,
        workSessionId: session.id,
        intervalStart: start,
        intervalEnd: end,
        mouseClickCount: data.mouseClickCount,
        keyboardCount: data.keyboardCount,
        mouseMoveCount: data.mouseMoveCount,
        activeSeconds,
        idleSeconds,
        activityPercent,
        screenshotId: data.screenshotId || null,
        trackingScope: data.trackingScope || session.trackingScope,
        isPaused: data.isPaused,
        recordedAt: new Date(),
      },
    });

    if (data.screenshotId) {
      await prisma.employeeActivityScreenshot.updateMany({
        where: {
          id: data.screenshotId,
          employeeId: user.employeeId,
          workSessionId: session.id,
        },
        data: { activityLogId: log.id },
      });
    }

    if (data.idleSegments?.length) {
      await prisma.employeeIdleLog.createMany({
        data: data.idleSegments.map((seg) => ({
          employeeId: user.employeeId!,
          workSessionId: session.id,
          idleStartedAt: new Date(seg.idleStartedAt),
          idleEndedAt: seg.idleEndedAt ? new Date(seg.idleEndedAt) : null,
          idleSeconds: seg.idleSeconds,
          reason: seg.reason || "NO_INTERACTION",
        })),
      });
    }

    await prisma.employeeWorkSession.update({
      where: { id: session.id },
      data: {
        totalActiveSeconds: { increment: activeSeconds },
        totalIdleSeconds: { increment: idleSeconds },
        totalMouseClicks: { increment: data.mouseClickCount },
        totalKeyPresses: { increment: data.keyboardCount },
        totalMouseMoves: { increment: data.mouseMoveCount },
      },
    });

    return jsonOk(log, 201);
  });
}
