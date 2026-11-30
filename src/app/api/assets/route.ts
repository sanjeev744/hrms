import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { canAccessEmployeeRecord } from "@/lib/permissions";
import {
  assetInclude,
  canManageAssets,
  ensureDefaultAssetCategories,
  generateAssetCode,
  isComputerCategory,
  writeAssetAudit,
  writeAssetHistory,
} from "@/lib/assets";
import { parseDateInput } from "@/lib/utils";

const systemConfigSchema = z
  .object({
    systemName: z.string().optional().nullable(),
    cpuBrand: z.string().optional().nullable(),
    monitorBrand: z.string().optional().nullable(),
    processor: z.string().optional().nullable(),
    ramCapacity: z.string().optional().nullable(),
    storageType: z.enum(["SSD", "HDD", "NVMe", "Hybrid", "Other", ""]).optional().nullable(),
    storageCapacity: z.string().optional().nullable(),
    ssdCapacity: z.string().optional().nullable(),
    hddCapacity: z.string().optional().nullable(),
    graphicsCard: z.string().optional().nullable(),
    operatingSystem: z.string().optional().nullable(),
    osVersion: z.string().optional().nullable(),
    architecture: z.enum(["64-bit", "ARM", "32-bit", "Other", ""]).optional().nullable(),
    hostname: z.string().optional().nullable(),
    macAddress: z.string().optional().nullable(),
    ipAddress: z.string().optional().nullable(),
    otherComponents: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
  })
  .optional()
  .nullable();

const createSchema = z.object({
  categoryId: z.number().int(),
  name: z.string().min(1).max(200),
  brand: z.string().optional().nullable(),
  model: z.string().optional().nullable(),
  cpuBrand: z.string().optional().nullable(),
  monitorBrand: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
  status: z
    .enum([
      "AVAILABLE",
      "ASSIGNED",
      "UNDER_MAINTENANCE",
      "DAMAGED",
      "LOST",
      "RETURNED",
      "RETIRED",
    ])
    .optional()
    .default("AVAILABLE"),
  condition: z.string().optional().default("Good"),
  purchaseDate: z.string().optional().nullable(),
  warrantyExpiry: z.string().optional().nullable(),
  purchasePrice: z.number().optional().nullable(),
  vendor: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  systemConfiguration: systemConfigSchema,
});

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    await ensureDefaultAssetCategories();
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") || "").trim();
    const status = searchParams.get("status");
    const categoryId = searchParams.get("categoryId");
    const employeeId = searchParams.get("employeeId");
    const availableOnly = searchParams.get("availableOnly") === "1";
    const warrantyExpiring = searchParams.get("warrantyExpiring") === "1";
    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get("pageSize") || 25)));

    // Employees may only list their own assigned assets
    if (!canManageAssets(user)) {
      if (!user.employeeId) return jsonError("No employee profile", 400);
      const assignments = await prisma.assetAssignment.findMany({
        where: { employeeId: user.employeeId, status: "ACTIVE" },
        include: {
          asset: {
            include: {
              category: true,
              systemConfiguration: true,
            },
          },
        },
        orderBy: { assignedAt: "desc" },
      });
      return jsonOk({
        items: assignments.map((a) => ({
          ...a.asset,
          assignment: {
            id: a.id,
            assignedAt: a.assignedAt,
            expectedReturnAt: a.expectedReturnAt,
            conditionAtAssign: a.conditionAtAssign,
            accessories: a.accessories,
            remarks: a.remarks,
            status: a.status,
          },
        })),
        total: assignments.length,
      });
    }

    if (employeeId) {
      const empId = Number(employeeId);
      if (!canAccessEmployeeRecord(user, empId)) return jsonError("Forbidden", 403);
      const assignments = await prisma.assetAssignment.findMany({
        where: {
          employeeId: empId,
          ...(searchParams.get("activeOnly") === "1" ? { status: "ACTIVE" } : {}),
        },
        include: {
          asset: {
            include: {
              category: true,
              systemConfiguration: true,
            },
          },
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
            },
          },
        },
        orderBy: { assignedAt: "desc" },
      });
      return jsonOk({
        items: assignments.map((a) => ({
          ...a.asset,
          assignment: a,
        })),
        total: assignments.length,
      });
    }

    const where: Record<string, unknown> = { deletedAt: null };
    if (status) where.status = status;
    if (availableOnly) where.status = "AVAILABLE";
    if (categoryId) where.categoryId = Number(categoryId);
    if (warrantyExpiring) {
      const now = new Date();
      const in30 = new Date();
      in30.setDate(in30.getDate() + 30);
      where.warrantyExpiry = { gte: now, lte: in30 };
    }
    if (q) {
      where.OR = [
        { assetCode: { contains: q } },
        { name: { contains: q } },
        { brand: { contains: q } },
        { model: { contains: q } },
        { serialNumber: { contains: q } },
      ];
    }

    const [total, items] = await Promise.all([
      prisma.asset.count({ where }),
      prisma.asset.findMany({
        where,
        include: {
          category: true,
          systemConfiguration: true,
          currentAssignment: {
            include: {
              employee: {
                select: {
                  id: true,
                  employeeCode: true,
                  firstName: true,
                  lastName: true,
                },
              },
            },
          },
        },
        orderBy: { id: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return jsonOk({ items, total, page, pageSize });
  });
}

export async function POST(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canManageAssets(user)) return jsonError("Forbidden", 403);
    await ensureDefaultAssetCategories();

    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid asset data", 400, parsed.error.flatten());

    const category = await prisma.assetCategory.findUnique({
      where: { id: parsed.data.categoryId },
    });
    if (!category || !category.isActive) return jsonError("Invalid category", 400);

    if (parsed.data.serialNumber) {
      const dup = await prisma.asset.findFirst({
        where: { serialNumber: parsed.data.serialNumber, deletedAt: null },
      });
      if (dup) return jsonError("Serial number already registered", 400);
    }

    const assetCode = await generateAssetCode();
    const status =
      parsed.data.status === "ASSIGNED" ? "AVAILABLE" : parsed.data.status || "AVAILABLE";

    const asset = await prisma.asset.create({
      data: {
        assetCode,
        categoryId: parsed.data.categoryId,
        name: parsed.data.name,
        brand: parsed.data.brand || null,
        model: parsed.data.model || null,
        cpuBrand: parsed.data.cpuBrand || null,
        monitorBrand: parsed.data.monitorBrand || null,
        serialNumber: parsed.data.serialNumber || null,
        status,
        condition: parsed.data.condition || "Good",
        purchaseDate: parsed.data.purchaseDate
          ? parseDateInput(parsed.data.purchaseDate)
          : null,
        warrantyExpiry: parsed.data.warrantyExpiry
          ? parseDateInput(parsed.data.warrantyExpiry)
          : null,
        purchasePrice: parsed.data.purchasePrice ?? null,
        vendor: parsed.data.vendor || null,
        notes: parsed.data.notes || null,
        createdById: user.id,
        ...(isComputerCategory(category.code) && parsed.data.systemConfiguration
          ? {
              systemConfiguration: {
                create: {
                  systemName: parsed.data.systemConfiguration.systemName || null,
                  cpuBrand:
                    parsed.data.systemConfiguration.cpuBrand ||
                    parsed.data.cpuBrand ||
                    null,
                  monitorBrand:
                    parsed.data.systemConfiguration.monitorBrand ||
                    parsed.data.monitorBrand ||
                    null,
                  processor: parsed.data.systemConfiguration.processor || null,
                  ramCapacity: parsed.data.systemConfiguration.ramCapacity || null,
                  storageType: parsed.data.systemConfiguration.storageType || null,
                  storageCapacity: parsed.data.systemConfiguration.storageCapacity || null,
                  ssdCapacity: parsed.data.systemConfiguration.ssdCapacity || null,
                  hddCapacity: parsed.data.systemConfiguration.hddCapacity || null,
                  graphicsCard: parsed.data.systemConfiguration.graphicsCard || null,
                  operatingSystem: parsed.data.systemConfiguration.operatingSystem || null,
                  osVersion: parsed.data.systemConfiguration.osVersion || null,
                  architecture: parsed.data.systemConfiguration.architecture || null,
                  hostname: parsed.data.systemConfiguration.hostname || null,
                  macAddress: parsed.data.systemConfiguration.macAddress || null,
                  ipAddress: parsed.data.systemConfiguration.ipAddress || null,
                  otherComponents: parsed.data.systemConfiguration.otherComponents || null,
                  notes: parsed.data.systemConfiguration.notes || null,
                },
              },
            }
          : {}),
      },
      include: assetInclude(),
    });

    await writeAssetHistory({
      assetId: asset.id,
      action: "CREATED",
      toStatus: asset.status,
      notes: `Asset ${assetCode} created`,
      performedById: user.id,
    });
    await writeAssetAudit({
      assetId: asset.id,
      userId: user.id,
      action: "CREATE_ASSET",
      details: { assetCode },
      ipAddress: getClientIp(request),
    });

    return jsonOk(asset, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
