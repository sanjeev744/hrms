const { PrismaClient } = require("@prisma/client");
const fs = require("fs");
const path = require("path");

const p = new PrismaClient();

(async () => {
  const rows = await p.companySetting.findMany({
    where: {
      key: {
        in: ["digital_signature_path", "company_stamp_path", "digital_signatory_name"],
      },
    },
  });
  console.log("settings:", JSON.stringify(rows, null, 2));

  const root = path.join(process.cwd(), "uploads", "letterhead");
  console.log(
    "uploads letterhead:",
    fs.existsSync(root) ? fs.readdirSync(root) : "missing"
  );

  const pub = path.join(process.cwd(), "public", "letterhead");
  console.log(
    "public letterhead:",
    fs.existsSync(pub) ? fs.readdirSync(pub).slice(0, 30) : "missing"
  );

  await p.$disconnect();
})().catch(async (e) => {
  console.error(e);
  await p.$disconnect();
  process.exit(1);
});
