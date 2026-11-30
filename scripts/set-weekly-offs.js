const { PrismaClient } = require("@prisma/client");

async function main() {
  const prisma = new PrismaClient();
  await prisma.companySetting.upsert({
    where: { key: "saturday_off_policy" },
    create: { key: "saturday_off_policy", value: "ALTERNATE_2_4" },
    update: { value: "ALTERNATE_2_4" },
  });
  await prisma.companySetting.upsert({
    where: { key: "weekly_working_days" },
    create: { key: "weekly_working_days", value: [1, 2, 3, 4, 5, 6] },
    update: { value: [1, 2, 3, 4, 5, 6] },
  });
  console.log("Saved: Sunday permanently off, 2nd & 4th Saturday off");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
