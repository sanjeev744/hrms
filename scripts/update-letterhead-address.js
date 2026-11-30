const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();
const ADDRESS =
  "TDI South Ex II, SCO 421-422, Sector 117, Sahibzada Ajit Singh Nagar, Punjab 160055";
const PHONE = "077430 27656";

async function main() {
  const rows = await prisma.companyLetterhead.findMany();
  for (const row of rows) {
    const phone = row.phone || PHONE;
    const email = row.email || "sanjeevkambojekrocx@gmail.com";
    const phoneLabel = /^phone\s*no\s*:/i.test(String(phone).trim())
      ? String(phone).trim()
      : `Phone No : ${String(phone).trim()}`;
    await prisma.companyLetterhead.update({
      where: { id: row.id },
      data: {
        addressLine1: ADDRESS,
        phone: PHONE,
        footerText: `${ADDRESS}  ${phoneLabel}, E-MAIL : ${email}`,
      },
    });
    console.log("updated letterhead", row.id);
  }

  await prisma.companySetting.upsert({
    where: { key: "company_address" },
    create: { key: "company_address", value: ADDRESS },
    update: { value: ADDRESS },
  });
  await prisma.companySetting.upsert({
    where: { key: "company_phone" },
    create: { key: "company_phone", value: PHONE },
    update: { value: PHONE },
  });
  console.log("updated company address/phone settings");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
