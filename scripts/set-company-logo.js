const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

async function main() {
  const src = path.join(process.cwd(), "public", "letterhead", "ekrocx-logo-white.png");
  if (!fs.existsSync(src)) {
    throw new Error("Source logo missing: " + src);
  }
  const buf = fs.readFileSync(src);
  for (const d of ["public/letterhead", "uploads/letterhead"]) {
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "company-logo.png"), buf);
    fs.writeFileSync(path.join(d, "logo.png"), buf);
    fs.writeFileSync(path.join(d, "logo.jpeg"), buf);
  }

  await prisma.companySetting.upsert({
    where: { key: "company_logo" },
    create: { key: "company_logo", value: "letterhead/company-logo.png" },
    update: { value: "letterhead/company-logo.png" },
  });
  await prisma.companyLetterhead.updateMany({
    data: { logoPath: "letterhead/company-logo.png" },
  });
  console.log("Company logo set to letterhead/company-logo.png");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
