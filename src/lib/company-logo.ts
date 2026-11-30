import { copyFile, mkdir, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "./prisma";
import { getUploadRoot } from "./files";
import { setCompanySetting } from "./settings";

export async function syncCompanyLogo(file: File) {
  const ext = path.extname(file.name).toLowerCase() || ".png";
  const allowed = [".png", ".jpg", ".jpeg", ".webp"];
  if (!allowed.includes(ext)) {
    return { ok: false as const, error: "Logo must be PNG, JPG, or WEBP." };
  }
  if (file.size > 5 * 1024 * 1024) {
    return { ok: false as const, error: "Logo must be under 5MB." };
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const uploadDir = path.join(getUploadRoot(), "letterhead");
  const publicDir = path.join(process.cwd(), "public", "letterhead");
  await mkdir(uploadDir, { recursive: true });
  await mkdir(publicDir, { recursive: true });

  const storedName = `company-logo${ext === ".jpeg" ? ".jpg" : ext}`;
  const relativePath = `letterhead/${storedName}`;
  const uploadFull = path.join(uploadDir, storedName);

  await writeFile(uploadFull, buffer);

  // Stable public paths used by document preview/templates
  const publicPrimary = path.join(publicDir, storedName.endsWith(".png") ? "logo.png" : "logo.jpeg");
  await writeFile(publicPrimary, buffer);
  // Keep both aliases so existing img/pdf loaders work
  await writeFile(path.join(publicDir, "logo.png"), buffer);
  await writeFile(path.join(publicDir, "logo.jpeg"), buffer);
  await writeFile(path.join(uploadDir, "logo.png"), buffer);
  await writeFile(path.join(uploadDir, "logo.jpeg"), buffer);

  await setCompanySetting("company_logo", relativePath);

  const letterhead = await prisma.companyLetterhead.findFirst({
    where: { isDefault: true },
  });
  if (letterhead) {
    await prisma.companyLetterhead.update({
      where: { id: letterhead.id },
      data: { logoPath: relativePath },
    });
  } else {
    await prisma.companyLetterhead.create({
      data: {
        name: "Default Letterhead",
        isDefault: true,
        logoPath: relativePath,
        companyName: "Ekrocx Technologies",
        addressLine1:
          "TDI South Ex II, SCO 421-422, Sector 117, Sahibzada Ajit Singh Nagar, Punjab 160055",
        phone: "077430 27656",
        email: "sanjeevkambojekrocx@gmail.com",
        website: "https://ekrocx.com/",
        footerText:
          "TDI South Ex II, SCO 421-422, Sector 117, Sahibzada Ajit Singh Nagar, Punjab 160055  Phone No : 077430 27656, E-MAIL : sanjeevkambojekrocx@gmail.com",
      },
    });
  }

  return {
    ok: true as const,
    logoPath: relativePath,
    publicUrl: `/letterhead/logo.png?v=${Date.now()}`,
  };
}

export async function seedProvidedLogoIfMissing(sourceAbsPath: string) {
  try {
    const uploadDir = path.join(getUploadRoot(), "letterhead");
    const publicDir = path.join(process.cwd(), "public", "letterhead");
    await mkdir(uploadDir, { recursive: true });
    await mkdir(publicDir, { recursive: true });
    await copyFile(sourceAbsPath, path.join(uploadDir, "company-logo.png"));
    await copyFile(sourceAbsPath, path.join(uploadDir, "logo.png"));
    await copyFile(sourceAbsPath, path.join(uploadDir, "logo.jpeg"));
    await copyFile(sourceAbsPath, path.join(publicDir, "logo.png"));
    await copyFile(sourceAbsPath, path.join(publicDir, "logo.jpeg"));
    await setCompanySetting("company_logo", "letterhead/company-logo.png");
    await prisma.companyLetterhead.updateMany({
      where: { isDefault: true },
      data: { logoPath: "letterhead/company-logo.png" },
    });
    return true;
  } catch {
    return false;
  }
}
