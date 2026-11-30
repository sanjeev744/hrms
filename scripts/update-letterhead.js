const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  const result = await prisma.companyLetterhead.updateMany({
    data: {
      logoPath: "letterhead/logo.jpeg",
      website: "https://ekrocx.com/",
      footerText:
        "Plot No E-288 3rd Floor Indl. Area Phase-A, Sahibzada Ajit Singh Nagar, Punjab 160055  077430 27656, E-MAIL : sanjeevkambojekrocx@gmail.com",
    },
  });
  console.log("updated", result);
  console.log(await prisma.companyLetterhead.findFirst());
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
