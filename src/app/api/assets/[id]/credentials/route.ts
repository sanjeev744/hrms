import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { canManageAssetCredentials, writeAssetAudit } from "@/lib/assets";
import { encryptSecret } from "@/lib/asset-vault";

type Ctx = { params: { id: string } };

const schema = z.object({
  username: z.string().optional().nullable(),
  password: z.string().min(1, "Password / secret is required"),
  credentialType: z.string().optional().default("SYSTEM_LOGIN"),
  authorizedRoles: z.array(z.enum(["SUPER_ADMIN", "HR_MANAGER"])).optional(),
});

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManageAssetCredentials(user)) return jsonError("Forbidden", 403);
    const assetId = Number(ctx.params.id);
    const items = await prisma.assetCredentialReference.findMany({
      where: { assetId },
      select: {
        id: true,
        username: true,
        vaultId: true,
        credentialType: true,
        authorizedRoles: true,
        lastUpdatedAt: true,
        createdAt: true,
      },
      orderBy: { id: "desc" },
    });
    return jsonOk({ items });
  }, ["SUPER_ADMIN"]);
}

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManageAssetCredentials(user)) return jsonError("Forbidden", 403);
    const assetId = Number(ctx.params.id);
    const asset = await prisma.asset.findFirst({ where: { id: assetId, deletedAt: null } });
    if (!asset) return jsonError("Asset not found", 404);

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid credentials payload", 400, parsed.error.flatten());

    const sealed = encryptSecret(parsed.data.password);
    const roles = parsed.data.authorizedRoles || ["SUPER_ADMIN"];

    const ref = await prisma.assetCredentialReference.create({
      data: {
        assetId,
        username: parsed.data.username || null,
        vaultId: sealed.vaultId,
        encryptedSecret: sealed.encryptedSecret,
        encryptionIv: sealed.encryptionIv,
        encryptionTag: sealed.encryptionTag,
        credentialType: parsed.data.credentialType || "SYSTEM_LOGIN",
        authorizedRoles: roles,
        lastUpdatedAt: new Date(),
        createdById: user.id,
      },
      select: {
        id: true,
        username: true,
        vaultId: true,
        credentialType: true,
        authorizedRoles: true,
        lastUpdatedAt: true,
        createdAt: true,
      },
    });

    await writeAssetAudit({
      assetId,
      userId: user.id,
      action: "STORE_ASSET_CREDENTIAL",
      details: { credentialId: ref.id, vaultId: ref.vaultId, credentialType: ref.credentialType },
      ipAddress: getClientIp(request),
    });

    return jsonOk(ref, 201);
  }, ["SUPER_ADMIN"]);
}
