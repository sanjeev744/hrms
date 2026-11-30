import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canGenerateDocuments, canManageLetterhead } from "@/lib/permissions";
import { getDefaultLetterhead } from "@/lib/document-generator";
import { syncCompanyLogo } from "@/lib/company-logo";

export async function GET() {
  return withAuth(async ({ user }) => {
    if (!canGenerateDocuments(user) && user.role !== "SUPER_ADMIN") {
      return jsonError("Forbidden", 403);
    }
    const item = await getDefaultLetterhead();
    return jsonOk(item);
  });
}

const updateSchema = z.object({
  companyName: z.string().min(2).max(200).optional(),
  addressLine1: z.string().optional().nullable(),
  addressLine2: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  website: z.string().optional().nullable(),
  registrationInfo: z.string().optional().nullable(),
  footerText: z.string().optional().nullable(),
  confidentialityNote: z.string().optional().nullable(),
  primaryColor: z.string().optional(),
});

export async function PUT(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canManageLetterhead(user)) return jsonError("Forbidden", 403);

    const contentType = request.headers.get("content-type") || "";
    const letterhead = await getDefaultLetterhead();

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const logo = form.get("logo");
      const data: Record<string, string | null> = {};
      for (const key of [
        "companyName",
        "addressLine1",
        "addressLine2",
        "phone",
        "email",
        "website",
        "registrationInfo",
        "footerText",
        "confidentialityNote",
        "primaryColor",
      ]) {
        const val = form.get(key);
        if (typeof val === "string") data[key] = val;
      }

      let logoPath = letterhead.logoPath;
      if (logo instanceof File && logo.size > 0) {
        const saved = await syncCompanyLogo(logo);
        if (!saved.ok) return jsonError(saved.error, 400);
        logoPath = saved.logoPath;
      }

      const updated = await prisma.companyLetterhead.update({
        where: { id: letterhead.id },
        data: {
          companyName: data.companyName || letterhead.companyName,
          addressLine1: data.addressLine1 ?? letterhead.addressLine1,
          addressLine2: data.addressLine2 ?? letterhead.addressLine2,
          phone: data.phone ?? letterhead.phone,
          email: data.email ?? letterhead.email,
          website: data.website ?? letterhead.website,
          registrationInfo: data.registrationInfo ?? letterhead.registrationInfo,
          footerText: data.footerText ?? letterhead.footerText,
          confidentialityNote: data.confidentialityNote ?? letterhead.confidentialityNote,
          primaryColor: data.primaryColor || letterhead.primaryColor,
          logoPath,
        },
      });
      return jsonOk(updated);
    }

    const body = updateSchema.parse(await request.json());
    const updated = await prisma.companyLetterhead.update({
      where: { id: letterhead.id },
      data: body,
    });
    return jsonOk(updated);
  });
}
