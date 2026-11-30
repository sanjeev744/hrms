import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { canManageAssetCredentials, writeAssetAudit } from "@/lib/assets";
import { decryptSecret } from "@/lib/asset-vault";
import { verifyPassword } from "@/lib/auth";

type Ctx = { params: { id: string } };

const schema = z.object({
  credentialId: z.number().int(),
  password: z.string().min(1),
});

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    if (!canManageAssetCredentials(user)) return jsonError("Forbidden", 403);
    const assetId = Number(ctx.params.id);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid request", 400);

    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    if (!dbUser) return jsonError("User not found", 404);
    const ok = await verifyPassword(parsed.data.password, dbUser.passwordHash);
    if (!ok) {
      await writeAssetAudit({
        assetId,
        userId: user.id,
        action: "CREDENTIAL_REVEAL_DENIED",
        details: { credentialId: parsed.data.credentialId, reason: "bad_password" },
        ipAddress: getClientIp(request),
      });
      return jsonError("Re-authentication failed", 401);
    }

    const cred = await prisma.assetCredentialReference.findFirst({
      where: { id: parsed.data.credentialId, assetId },
    });
    if (!cred) return jsonError("Credential not found", 404);

    const roles = Array.isArray(cred.authorizedRoles)
      ? (cred.authorizedRoles as string[])
      : ["SUPER_ADMIN"];
    if (!roles.includes(user.role)) return jsonError("Not authorized for this credential", 403);

    const secret = decryptSecret({
      encryptedSecret: cred.encryptedSecret,
      encryptionIv: cred.encryptionIv,
      encryptionTag: cred.encryptionTag,
    });

    await writeAssetAudit({
      assetId,
      userId: user.id,
      action: "CREDENTIAL_REVEALED",
      details: { credentialId: cred.id, vaultId: cred.vaultId },
      ipAddress: getClientIp(request),
    });

    return jsonOk({
      id: cred.id,
      username: cred.username,
      vaultId: cred.vaultId,
      credentialType: cred.credentialType,
      secret,
      revealedAt: new Date().toISOString(),
    });
  }, ["SUPER_ADMIN"]);
}
