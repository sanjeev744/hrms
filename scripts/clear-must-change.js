const {PrismaClient}=require("@prisma/client");
const p=new PrismaClient();
p.user.updateMany({data:{mustChangePassword:false}})
  .then(r=>{console.log("updated",r.count); return p.$disconnect();});
