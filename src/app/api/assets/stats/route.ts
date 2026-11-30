import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk } from "@/lib/api";

export async function GET() {
  return withAuth(async () => {
    const now = new Date();
    const in30 = new Date();
    in30.setDate(in30.getDate() + 30);

    const [total, available, assigned, damaged, maintenance, returned, retired, warrantyExpiring] =
      await Promise.all([
        prisma.asset.count({ where: { deletedAt: null } }),
        prisma.asset.count({ where: { deletedAt: null, status: "AVAILABLE" } }),
        prisma.asset.count({ where: { deletedAt: null, status: "ASSIGNED" } }),
        prisma.asset.count({ where: { deletedAt: null, status: "DAMAGED" } }),
        prisma.asset.count({ where: { deletedAt: null, status: "UNDER_MAINTENANCE" } }),
        prisma.asset.count({ where: { deletedAt: null, status: "RETURNED" } }),
        prisma.asset.count({ where: { deletedAt: null, status: "RETIRED" } }),
        prisma.asset.findMany({
          where: {
            deletedAt: null,
            warrantyExpiry: { gte: now, lte: in30 },
          },
          select: {
            id: true,
            assetCode: true,
            name: true,
            warrantyExpiry: true,
          },
          orderBy: { warrantyExpiry: "asc" },
          take: 20,
        }),
      ]);

    return jsonOk({
      total,
      available,
      assigned,
      damaged,
      maintenance,
      returned,
      retired,
      warrantyExpiring,
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
