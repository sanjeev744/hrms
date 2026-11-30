const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

async function main() {
  const prisma = new PrismaClient();
  const passwordHash = await bcrypt.hash("ChangeMe@123", 12);
  const result = await prisma.user.updateMany({
    data: {
      passwordHash,
      mustChangePassword: true,
      passwordResetToken: null,
      passwordResetExp: null,
    },
  });
  console.log(`Reset password for ${result.count} users to ChangeMe@123`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
