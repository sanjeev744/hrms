import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import {
  assetInclude,
  canManageAssets,
  diffAssetConfig,
  isComputerCategory,
  snapshotAssetConfig,
  writeAssetAudit,
  writeAssetHistory,
} from "@/lib/assets";
import { parseDateInput } from "@/lib/utils";

type Ctx = { params: { id: string } };

const updateSchema = z.object({
  categoryId: z.number().int().optional(),
  name: z.string().min(1).max(200).optional(),
  brand: z.string().optional().nullable(),
  model: z.string().optional().nullable(),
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
    .optional(),
  condition: z.string().optional(),
  cpuBrand: z.string().optional().nullable(),
  monitorBrand: z.string().optional().nullable(),
  purchaseDate: z.string().optional().nullable(),
  warrantyExpiry: z.string().optional().nullable(),
  purchasePrice: z.number().optional().nullable(),
  vendor: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  systemConfiguration: z
    .object({
      systemName: z.string().optional().nullable(),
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
    })
    .optional()
    .nullable(),
});

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = Number(ctx.params.id);
    const asset = await prisma.asset.findFirst({
      where: { id, deletedAt: null },
      include: {
        ...assetInclude(),
        assignments: {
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
          orderBy: { assignedAt: "desc" },
          take: 20,
        },
      },
    });
    if (!asset) return jsonError("Asset not found", 404);

    if (!canManageAssets(user)) {
      const assignedToMe =
        asset.currentAssignment?.employeeId === user.employeeId ||
        asset.assignments.some((a) => a.employeeId === user.employeeId && a.status === "ACTIVE");
      if (!assignedToMe) return jsonError("Forbidden", 403);
      // Strip credential refs for employees
      return jsonOk({ ...asset, credentialRefs: [] });
    }

    return jsonOk(asset);
  });
}

export async function PATCH(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManageAssets(user)) return jsonError("Forbidden", 403);
    const id = Number(ctx.params.id);
    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid update", 400, parsed.error.flatten());

    const existing = await prisma.asset.findFirst({
      where: { id, deletedAt: null },
      include: { category: true, systemConfiguration: true },
    });
    if (!existing) return jsonError("Asset not found", 404);

    // Cannot manually set ASSIGNED without an assignment flow
    if (parsed.data.status === "ASSIGNED" && !existing.currentAssignmentId) {
      return jsonError("Use the assign action to mark an asset as assigned", 400);
    }
    if (
      parsed.data.status &&
      ["AVAILABLE", "RETIRED", "DAMAGED", "LOST", "UNDER_MAINTENANCE", "RETURNED"].includes(
        parsed.data.status
      ) &&
      existing.currentAssignmentId &&
      parsed.data.status !== "ASSIGNED"
    ) {
      return jsonError("Return or transfer the asset before changing status", 400);
    }

    const categoryId = parsed.data.categoryId || existing.categoryId;
    const category = await prisma.assetCategory.findUnique({ where: { id: categoryId } });

    const updated = await prisma.asset.update({
      where: { id },
      data: {
        categoryId,
        name: parsed.data.name,
        brand: parsed.data.brand === undefined ? undefined : parsed.data.brand,
        model: parsed.data.model === undefined ? undefined : parsed.data.model,
        cpuBrand: parsed.data.cpuBrand === undefined ? undefined : parsed.data.cpuBrand,
        monitorBrand:
          parsed.data.monitorBrand === undefined ? undefined : parsed.data.monitorBrand,
        serialNumber:
          parsed.data.serialNumber === undefined ? undefined : parsed.data.serialNumber,
        status: parsed.data.status,
        condition: parsed.data.condition,
        purchaseDate:
          parsed.data.purchaseDate === undefined
            ? undefined
            : parsed.data.purchaseDate
              ? parseDateInput(parsed.data.purchaseDate)
              : null,
        warrantyExpiry:
          parsed.data.warrantyExpiry === undefined
            ? undefined
            : parsed.data.warrantyExpiry
              ? parseDateInput(parsed.data.warrantyExpiry)
              : null,
        purchasePrice:
          parsed.data.purchasePrice === undefined ? undefined : parsed.data.purchasePrice,
        vendor: parsed.data.vendor === undefined ? undefined : parsed.data.vendor,
        notes: parsed.data.notes === undefined ? undefined : parsed.data.notes,
      },
      include: assetInclude(),
    });

    const brandPatch: { cpuBrand?: string | null; monitorBrand?: string | null } = {};
    if (parsed.data.cpuBrand !== undefined) brandPatch.cpuBrand = parsed.data.cpuBrand;
    if (parsed.data.monitorBrand !== undefined) brandPatch.monitorBrand = parsed.data.monitorBrand;

    if (
      (parsed.data.systemConfiguration || Object.keys(brandPatch).length) &&
      isComputerCategory(category?.code)
    ) {
      const nextConfig = snapshotAssetConfig({
        ...snapshotAssetConfig(existing.systemConfiguration),
        ...(parsed.data.systemConfiguration || {}),
        ...brandPatch,
      });
      const previousConfig = snapshotAssetConfig({
        ...(existing.systemConfiguration || {}),
        cpuBrand: existing.systemConfiguration?.cpuBrand || existing.cpuBrand,
        monitorBrand: existing.systemConfiguration?.monitorBrand || existing.monitorBrand,
      });
      const changes = diffAssetConfig(previousConfig, nextConfig);

      await prisma.assetSystemConfiguration.upsert({
        where: { assetId: id },
        create: { assetId: id, ...nextConfig },
        update: { ...nextConfig },
      });

      if (changes.length) {
        await prisma.assetConfigurationUpgrade.create({
          data: {
            assetId: id,
            previousConfiguration: previousConfig,
            newConfiguration: nextConfig,
            changes,
            upgradeDate: parseDateInput(new Date().toISOString().slice(0, 10)),
            remarks: "Updated via asset edit",
            updatedById: user.id,
          },
        });
        await writeAssetHistory({
          assetId: id,
          action: "CONFIGURATION_UPGRADE",
          notes: changes
            .map((c) => `${c.label}: ${c.oldValue || "—"} → ${c.newValue || "—"}`)
            .join("; "),
          performedById: user.id,
        });
      }
    }

    if (parsed.data.status && parsed.data.status !== existing.status) {
      await writeAssetHistory({
        assetId: id,
        action: "STATUS_CHANGE",
        fromStatus: existing.status,
        toStatus: parsed.data.status,
        performedById: user.id,
      });
    }

    await writeAssetAudit({
      assetId: id,
      userId: user.id,
      action: "UPDATE_ASSET",
      details: parsed.data,
      ipAddress: getClientIp(request),
    });

    return jsonOk(
      await prisma.asset.findUniqueOrThrow({ where: { id }, include: assetInclude() })
    );
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

export async function DELETE(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const id = Number(ctx.params.id);
    const asset = await prisma.asset.findFirst({ where: { id, deletedAt: null } });
    if (!asset) return jsonError("Asset not found", 404);
    if (asset.currentAssignmentId) {
      return jsonError("Return the asset before retiring/deleting", 400);
    }

    await prisma.asset.update({
      where: { id },
      data: { deletedAt: new Date(), status: "RETIRED" },
    });
    await writeAssetHistory({
      assetId: id,
      action: "RETIRED",
      fromStatus: asset.status,
      toStatus: "RETIRED",
      performedById: user.id,
    });
    await writeAssetAudit({
      assetId: id,
      userId: user.id,
      action: "DELETE_ASSET",
      ipAddress: getClientIp(request),
    });
    return jsonOk({ ok: true });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
