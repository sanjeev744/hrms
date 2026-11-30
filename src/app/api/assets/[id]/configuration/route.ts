import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import {
  assetInclude,
  canManageAssets,
  diffAssetConfig,
  snapshotAssetConfig,
  writeAssetAudit,
  writeAssetHistory,
  type AssetConfigValues,
} from "@/lib/assets";
import { parseDateInput } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> } | { params: { id: string } };

const configSchema = z.object({
  systemName: z.string().optional().nullable(),
  cpuBrand: z.string().optional().nullable(),
  monitorBrand: z.string().optional().nullable(),
  processor: z.string().optional().nullable(),
  ramCapacity: z.string().optional().nullable(),
  storageType: z.string().optional().nullable(),
  storageCapacity: z.string().optional().nullable(),
  ssdCapacity: z.string().optional().nullable(),
  hddCapacity: z.string().optional().nullable(),
  graphicsCard: z.string().optional().nullable(),
  operatingSystem: z.string().optional().nullable(),
  osVersion: z.string().optional().nullable(),
  architecture: z.string().optional().nullable(),
  hostname: z.string().optional().nullable(),
  macAddress: z.string().optional().nullable(),
  ipAddress: z.string().optional().nullable(),
  otherComponents: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  upgradeDate: z.string().optional().nullable(),
  remarks: z.string().max(2000).optional().nullable(),
});

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManageAssets(user)) return jsonError("Forbidden", 403);
    const params = await Promise.resolve(ctx.params);
    const id = Number(params.id);
    if (!Number.isFinite(id)) return jsonError("Invalid id", 400);

    const items = await prisma.assetConfigurationUpgrade.findMany({
      where: { assetId: id },
      include: {
        updatedBy: {
          select: {
            id: true,
            email: true,
            employee: { select: { firstName: true, lastName: true, employeeCode: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return jsonOk({ items });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function PUT(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManageAssets(user)) return jsonError("Forbidden", 403);

    const params = await Promise.resolve(ctx.params);
    const id = Number(params.id);
    if (!Number.isFinite(id)) return jsonError("Invalid id", 400);

    const asset = await prisma.asset.findFirst({
      where: { id, deletedAt: null },
      include: { category: true, systemConfiguration: true },
    });
    if (!asset) return jsonError("Asset not found", 404);

    const parsed = configSchema.safeParse(await request.json());
    if (!parsed.success) {
      return jsonError("Invalid configuration", 400, parsed.error.flatten());
    }

    const {
      upgradeDate: upgradeDateRaw,
      remarks,
      ...configFields
    } = parsed.data;

    const nextConfig = snapshotAssetConfig(configFields as AssetConfigValues);
    const previousConfig = snapshotAssetConfig({
      ...(asset.systemConfiguration || {}),
      cpuBrand: asset.systemConfiguration?.cpuBrand || asset.cpuBrand,
      monitorBrand: asset.systemConfiguration?.monitorBrand || asset.monitorBrand,
    } as AssetConfigValues);
    const changes = diffAssetConfig(previousConfig, nextConfig);

    if (!changes.length) {
      return jsonError("No configuration changes detected", 400);
    }

    const upgradeDate = upgradeDateRaw
      ? parseDateInput(upgradeDateRaw)
      : parseDateInput(new Date().toISOString().slice(0, 10));

    const updated = await prisma.$transaction(async (tx) => {
      await tx.assetSystemConfiguration.upsert({
        where: { assetId: id },
        create: { assetId: id, ...nextConfig },
        update: { ...nextConfig },
      });

      // Keep asset-level brand fields in sync for the Asset details card / create form
      await tx.asset.update({
        where: { id },
        data: {
          cpuBrand:
            parsed.data.cpuBrand !== undefined
              ? (parsed.data.cpuBrand || "").trim() || null
              : undefined,
          monitorBrand:
            parsed.data.monitorBrand !== undefined
              ? (parsed.data.monitorBrand || "").trim() || null
              : undefined,
        },
      });

      await tx.assetConfigurationUpgrade.create({
        data: {
          assetId: id,
          previousConfiguration: previousConfig,
          newConfiguration: nextConfig,
          changes,
          upgradeDate,
          remarks: (remarks || "").trim() || null,
          updatedById: user.id,
        },
      });

      return tx.asset.findUniqueOrThrow({
        where: { id },
        include: assetInclude(),
      });
    });

    const changeSummary = changes
      .map((c) => `${c.label}: ${c.oldValue || "—"} → ${c.newValue || "—"}`)
      .join("; ");

    await writeAssetHistory({
      assetId: id,
      action: "CONFIGURATION_UPGRADE",
      notes: changeSummary,
      performedById: user.id,
    });

    await writeAssetAudit({
      assetId: id,
      userId: user.id,
      action: "UPDATE_ASSET_CONFIGURATION",
      details: {
        changes,
        upgradeDate,
        remarks: (remarks || "").trim() || null,
      },
      ipAddress: getClientIp(request),
    });

    return jsonOk(updated);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
