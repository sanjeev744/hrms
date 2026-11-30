import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { getCompanySettings } from "@/lib/settings";
import { syncCompanyLogo } from "@/lib/company-logo";
import { createAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/api";

export async function GET() {
  return withAuth(async () => {
    const settings = await getCompanySettings();
    return jsonOk({
      company_logo: settings.company_logo || "",
      publicUrl: settings.company_logo
        ? `/letterhead/logo.png?v=${encodeURIComponent(settings.company_logo)}`
        : "/letterhead/logo.png",
    });
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    const form = await request.formData();
    const logo = form.get("logo");
    if (!(logo instanceof File) || logo.size === 0) {
      return jsonError("Please choose a logo image file.", 400);
    }

    const result = await syncCompanyLogo(logo);
    if (!result.ok) return jsonError(result.error, 400);

    await createAuditLog({
      userId: user.id,
      action: "UPDATE_COMPANY_LOGO",
      entityType: "CompanySetting",
      details: { logoPath: result.logoPath },
      ipAddress: getClientIp(request),
    });

    const settings = await getCompanySettings();
    return jsonOk({
      ...settings,
      publicUrl: result.publicUrl,
      logoPath: result.logoPath,
    });
  }, ["SUPER_ADMIN"]);
}
