import { z } from "zod";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { getCompanySettings, setCompanySetting } from "@/lib/settings";
import { createAuditLog } from "@/lib/audit";

const updateSchema = z.object({
  company_name: z.string().optional(),
  company_logo: z.string().optional(),
  company_address: z.string().optional(),
  company_email: z.string().email().optional().or(z.literal("")),
  company_phone: z.string().optional(),
  office_start_time: z.string().optional(),
  office_end_time: z.string().optional(),
  late_after_minutes: z.number().int().min(0).optional(),
  early_departure_minutes: z.number().int().min(0).optional(),
  weekly_working_days: z.array(z.number().int().min(0).max(6)).optional(),
  saturday_off_policy: z.enum(["NONE", "ALL", "ALTERNATE_2_4", "ALTERNATE_1_3"]).optional(),
  employee_id_prefix: z.string().optional(),
});

export async function GET() {
  return withAuth(async () => {
    const settings = await getCompanySettings();
    return jsonOk(settings);
  });
}

export async function PUT(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid input", 400, parsed.error.flatten());
    }

    for (const [key, value] of Object.entries(parsed.data)) {
      if (value !== undefined) {
        await setCompanySetting(key, value);
      }
    }

    const settings = await getCompanySettings();

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_SETTINGS",
      entityType: "CompanySetting",
      details: parsed.data,
      ipAddress: getClientIp(request),
    });

    return jsonOk(settings);
  }, ["SUPER_ADMIN"]);
}
