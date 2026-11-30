import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { getPayrollSettings, setPayrollSetting } from "@/lib/payroll";
import { createAuditLog } from "@/lib/audit";

export async function GET() {
  return withAuth(async () => {
    return jsonOk(await getPayrollSettings());
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function PUT(request: Request) {
  return withAuth(async ({ user }) => {
    const body = await request.json();
    if (!body || typeof body !== "object") return jsonError("Invalid payload", 400);

    const allowed = [
      "salary_divisor_type",
      "late_penalty_amount",
      "late_penalty_after_count",
      "early_departure_penalty_amount",
      "half_day_deduction_factor",
      "holidays_are_paid",
      "weekly_offs_are_paid",
      "pf_enabled",
      "pf_employee_percent",
      "esi_enabled",
      "esi_employee_percent",
      "esi_wage_ceiling",
      "professional_tax_amount",
      "professional_tax_threshold",
    ];

    for (const key of allowed) {
      if (key in body) await setPayrollSetting(key, body[key]);
    }

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_PAYROLL_SETTINGS",
      entityType: "PayrollSetting",
      details: body,
    });

    return jsonOk(await getPayrollSettings());
  }, ["SUPER_ADMIN"]);
}
