import { withAuth, jsonOk, getClientIp } from "@/lib/api";
import { purgeExpiredActivityScreenshots } from "@/lib/activity-retention";
import { createAuditLog } from "@/lib/audit";

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const result = await purgeExpiredActivityScreenshots();
    await createAuditLog({
      userId: user.id,
      action: "PURGE_ACTIVITY_SCREENSHOTS",
      entityType: "EmployeeActivityScreenshot",
      details: result,
      ipAddress: getClientIp(request),
    });
    return jsonOk(result);
  }, ["SUPER_ADMIN"]);
}
