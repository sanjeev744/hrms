import { createCipheriv, createDecipheriv, randomBytes, scryptSync, createHash } from "crypto";

const ALGO = "aes-256-gcm";

function getVaultKey(): Buffer {
  const raw = process.env.ASSET_VAULT_KEY || process.env.SESSION_SECRET || "dev-asset-vault-key";
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  return scryptSync(raw, "hrms-asset-vault-v1", 32);
}

export function encryptSecret(plaintext: string): {
  vaultId: string;
  encryptedSecret: string;
  encryptionIv: string;
  encryptionTag: string;
} {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, getVaultKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const vaultId = createHash("sha256")
    .update(`${Date.now()}-${randomBytes(8).toString("hex")}`)
    .digest("hex")
    .slice(0, 32);

  return {
    vaultId: `VAULT-${vaultId.toUpperCase()}`,
    encryptedSecret: encrypted.toString("base64"),
    encryptionIv: iv.toString("base64"),
    encryptionTag: tag.toString("base64"),
  };
}

export function decryptSecret(input: {
  encryptedSecret: string;
  encryptionIv: string;
  encryptionTag: string;
}): string {
  const decipher = createDecipheriv(
    ALGO,
    getVaultKey(),
    Buffer.from(input.encryptionIv, "base64")
  );
  decipher.setAuthTag(Buffer.from(input.encryptionTag, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(input.encryptedSecret, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}
