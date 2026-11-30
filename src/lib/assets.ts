import { prisma } from "./prisma";
import type { SessionUser } from "./session-options";
import { isAdmin, isHrOrAdmin } from "./permissions";

export const DEFAULT_ASSET_CATEGORIES = [
  { name: "Desktop Computer", code: "DESKTOP", sortOrder: 1 },
  { name: "Laptop", code: "LAPTOP", sortOrder: 2 },
  { name: "Keyboard", code: "KEYBOARD", sortOrder: 3 },
  { name: "Mouse", code: "MOUSE", sortOrder: 4 },
  { name: "Monitor", code: "MONITOR", sortOrder: 5 },
  { name: "Headphones / Headset", code: "HEADSET", sortOrder: 6 },
  { name: "Webcam", code: "WEBCAM", sortOrder: 7 },
  { name: "Printer", code: "PRINTER", sortOrder: 8 },
  { name: "Mobile Phone", code: "MOBILE", sortOrder: 9 },
  { name: "Tablet", code: "TABLET", sortOrder: 10 },
  { name: "UPS", code: "UPS", sortOrder: 11 },
  { name: "External Hard Drive", code: "EXT_HDD", sortOrder: 12 },
  { name: "Other IT Equipment", code: "OTHER", sortOrder: 13 },
] as const;

export function canManageAssets(user: SessionUser) {
  return isHrOrAdmin(user);
}

export function canManageAssetCredentials(user: SessionUser) {
  return isAdmin(user);
}

export function isComputerCategory(code?: string | null) {
  const c = (code || "").toUpperCase();
  return (
    c === "DESKTOP" ||
    c === "LAPTOP" ||
    c === "TABLET" ||
    c === "MOBILE" ||
    c === "OTHER"
  );
}

/** Categories that typically store hardware/system specs. */
export function supportsSystemConfiguration(code?: string | null) {
  return isComputerCategory(code);
}

export async function ensureDefaultAssetCategories() {
  for (const cat of DEFAULT_ASSET_CATEGORIES) {
    await prisma.assetCategory.upsert({
      where: { code: cat.code },
      create: {
        name: cat.name,
        code: cat.code,
        sortOrder: cat.sortOrder,
        isSystem: true,
        isActive: true,
      },
      update: {
        name: cat.name,
        sortOrder: cat.sortOrder,
        isSystem: true,
      },
    });
  }
}

export async function generateAssetCode() {
  const latest = await prisma.asset.findFirst({
    where: { assetCode: { startsWith: "AST-" } },
    orderBy: { id: "desc" },
    select: { assetCode: true },
  });
  let next = 1;
  if (latest?.assetCode) {
    const match = latest.assetCode.match(/AST-(\d+)/i);
    if (match) next = Number(match[1]) + 1;
  }
  // Ensure uniqueness even if gaps/deletes exist
  for (let i = 0; i < 50; i++) {
    const code = `AST-${String(next + i).padStart(4, "0")}`;
    const exists = await prisma.asset.findUnique({ where: { assetCode: code } });
    if (!exists) return code;
  }
  return `AST-${Date.now().toString().slice(-8)}`;
}

export async function writeAssetHistory(params: {
  assetId: number;
  assignmentId?: number | null;
  employeeId?: number | null;
  action: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  notes?: string | null;
  performedById?: number | null;
}) {
  return prisma.assetAssignmentHistory.create({
    data: {
      assetId: params.assetId,
      assignmentId: params.assignmentId || null,
      employeeId: params.employeeId || null,
      action: params.action,
      fromStatus: params.fromStatus || null,
      toStatus: params.toStatus || null,
      notes: params.notes || null,
      performedById: params.performedById || null,
    },
  });
}

export async function writeAssetAudit(params: {
  assetId?: number | null;
  userId?: number | null;
  action: string;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}) {
  try {
    await prisma.assetAuditLog.create({
      data: {
        assetId: params.assetId || null,
        userId: params.userId || null,
        action: params.action,
        details: (params.details || {}) as object,
        ipAddress: params.ipAddress || null,
      },
    });
  } catch (error) {
    console.error("Failed to write asset audit log", error);
  }
}

export const ASSET_CONFIG_FIELDS = [
  { key: "systemName", label: "System name" },
  { key: "cpuBrand", label: "CPU Brand" },
  { key: "monitorBrand", label: "Monitor Brand" },
  { key: "processor", label: "Processor / CPU" },
  { key: "ramCapacity", label: "RAM" },
  { key: "storageType", label: "Primary storage type" },
  { key: "ssdCapacity", label: "SSD Size" },
  { key: "hddCapacity", label: "HDD" },
  { key: "graphicsCard", label: "Graphics card" },
  { key: "operatingSystem", label: "Operating system" },
  { key: "architecture", label: "Architecture" },
  { key: "otherComponents", label: "Other components" },
  { key: "notes", label: "Notes" },
] as const;

export type AssetConfigFieldKey = (typeof ASSET_CONFIG_FIELDS)[number]["key"];

export type AssetConfigValues = Partial<Record<AssetConfigFieldKey, string | null>>;

export type AssetConfigChange = {
  field: AssetConfigFieldKey;
  label: string;
  oldValue: string | null;
  newValue: string | null;
};

export function normalizeConfigValue(value?: string | null): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
}

export function snapshotAssetConfig(
  config?: AssetConfigValues | null
): Record<AssetConfigFieldKey, string | null> {
  const snap = {} as Record<AssetConfigFieldKey, string | null>;
  for (const field of ASSET_CONFIG_FIELDS) {
    snap[field.key] = normalizeConfigValue(config?.[field.key] ?? null);
  }
  return snap;
}

export function diffAssetConfig(
  previous: AssetConfigValues | null | undefined,
  next: AssetConfigValues
): AssetConfigChange[] {
  const before = snapshotAssetConfig(previous);
  const after = snapshotAssetConfig(next);
  const changes: AssetConfigChange[] = [];
  for (const field of ASSET_CONFIG_FIELDS) {
    if (before[field.key] !== after[field.key]) {
      changes.push({
        field: field.key,
        label: field.label,
        oldValue: before[field.key],
        newValue: after[field.key],
      });
    }
  }
  return changes;
}

export function assetInclude() {
  return {
    category: true,
    systemConfiguration: true,
    configurationUpgrades: {
      orderBy: { createdAt: "desc" as const },
      take: 50,
      include: {
        updatedBy: {
          select: {
            id: true,
            email: true,
            employee: { select: { firstName: true, lastName: true, employeeCode: true } },
          },
        },
      },
    },
    currentAssignment: {
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            email: true,
            department: { select: { name: true } },
            employmentStatus: true,
          },
        },
      },
    },
    documents: { orderBy: { createdAt: "desc" as const }, take: 20 },
    credentialRefs: {
      select: {
        id: true,
        username: true,
        vaultId: true,
        credentialType: true,
        authorizedRoles: true,
        lastUpdatedAt: true,
        createdAt: true,
        // never select encryptedSecret in list responses
      },
    },
    maintenanceLogs: { orderBy: { startedAt: "desc" as const }, take: 10 },
    assignmentHistory: { orderBy: { createdAt: "desc" as const }, take: 30 },
  };
}
