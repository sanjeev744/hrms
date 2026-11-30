const {PrismaClient}=require("@prisma/client");
const p=new PrismaClient();
p.companyLeavePolicy.update({
  where:{id:2},
  data:{
    pdfPath:"policies/ekrocx-leave-policy-2023-2024.pdf",
    notes:"Rules mirrored from 2023-24 Ekrocx policy. Confirm before relying on for 2026-27."
  }
}).then(()=>{console.log("ok"); return p.$disconnect();});
