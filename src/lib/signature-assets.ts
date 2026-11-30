import { access, copyFile, mkdir, readFile, unlink, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "./prisma";
import { getUploadRoot } from "./files";

export type SignatureAssets = {
  signaturePath: string | null;
  stampPath: string | null;
  signatoryName: string;
  signatureUrl: string | null;
  stampUrl: string | null;
};

export type UploadBlob = {
  name?: string;
  type?: string;
  size: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
};

const SIGNATURE_KEY = "digital_signature_path";
const STAMP_KEY = "company_stamp_path";
const SIGNATORY_NAME_KEY = "digital_signatory_name";

function unwrap(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string") return value || null;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object" && value && "value" in value) {
    const inner = (value as { value: unknown }).value;
    if (typeof inner === "string") return inner || null;
    if (inner == null) return null;
    return String(inner);
  }
  return null;
}

async function fileExists(fullPath: string) {
  try {
    await access(fullPath);
    return true;
  } catch {
    return false;
  }
}

/** Ensure upload asset is mirrored under public/ so <img src="/letterhead/..."> works. */
async function ensurePublicMirror(relativePath?: string | null) {
  if (!relativePath) return null;
  const uploadFull = path.join(getUploadRoot(), relativePath);
  const publicFull = path.join(process.cwd(), "public", relativePath);
  if (!(await fileExists(uploadFull))) {
    // Fall back to public-only assets
    if (await fileExists(publicFull)) return relativePath;
    return null;
  }
  await mkdir(path.dirname(publicFull), { recursive: true });
  if (!(await fileExists(publicFull))) {
    await copyFile(uploadFull, publicFull);
  }
  return relativePath;
}

/**
 * Preview URL:
 * 1) static /letterhead/... (no auth)
 * 2) /api/files/... fallback for authenticated sessions
 */
export function publicAssetUrl(relativePath?: string | null) {
  if (!relativePath) return null;
  const base = path.basename(relativePath);
  return `/letterhead/${base}`;
}

export function apiFileUrl(relativePath?: string | null) {
  if (!relativePath) return null;
  return `/api/files/${relativePath.replace(/^\/+/, "")}`;
}

function cacheBustedUrl(relativePath?: string | null, preferApi = false) {
  const base = preferApi ? apiFileUrl(relativePath) : publicAssetUrl(relativePath);
  return base ? `${base}?v=${Date.now()}` : null;
}

async function setSetting(key: string, value: string) {
  await prisma.companySetting.upsert({
    where: { key },
    create: { key, value: value as unknown as object },
    update: { value: value as unknown as object },
  });
}

async function clearSetting(key: string) {
  await prisma.companySetting.deleteMany({ where: { key } });
}

export async function getSignatureAssets(): Promise<SignatureAssets> {
  const rows = await prisma.companySetting.findMany({
    where: { key: { in: [SIGNATURE_KEY, STAMP_KEY, SIGNATORY_NAME_KEY] } },
  });
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  let signaturePath = unwrap(map[SIGNATURE_KEY]);
  let stampPath = unwrap(map[STAMP_KEY]);
  const signatoryName = unwrap(map[SIGNATORY_NAME_KEY]) || "Authorized Signatory";

  // Drop orphaned DB paths when the file is missing from both uploads and public
  const resolveExisting = async (relative?: string | null, key?: string) => {
    if (!relative) return null;
    const uploadFull = path.join(getUploadRoot(), relative);
    const publicFull = path.join(process.cwd(), "public", relative);
    const inUpload = await fileExists(uploadFull);
    const inPublic = await fileExists(publicFull);
    if (!inUpload && !inPublic) {
      if (key) await clearSetting(key);
      return null;
    }
    if (inUpload && !inPublic) await ensurePublicMirror(relative);
    return relative;
  };

  signaturePath = await resolveExisting(signaturePath, SIGNATURE_KEY);
  stampPath = await resolveExisting(stampPath, STAMP_KEY);

  return {
    signaturePath,
    stampPath,
    signatoryName,
    signatureUrl: cacheBustedUrl(signaturePath, false),
    stampUrl: cacheBustedUrl(stampPath, false),
  };
}

function resolveExt(file: UploadBlob) {
  const rawName = (file.name || "").trim();
  const fromName = path.extname(rawName).toLowerCase();
  const fromMime =
    file.type === "image/png"
      ? ".png"
      : file.type === "image/webp"
        ? ".webp"
        : file.type === "image/jpeg" || file.type === "image/jpg"
          ? ".jpg"
          : "";
  const ext = fromName || fromMime || ".png";
  return ext === ".jpeg" ? ".jpg" : ext;
}

export function isUploadBlob(value: unknown): value is UploadBlob {
  if (!value || typeof value === "string") return false;
  const maybe = value as UploadBlob;
  return typeof maybe.arrayBuffer === "function" && typeof maybe.size === "number" && maybe.size > 0;
}

export async function saveSignatureAsset(
  kind: "signature" | "stamp",
  file: UploadBlob
): Promise<{ ok: true; path: string; url: string } | { ok: false; error: string }> {
  const ext = resolveExt(file);
  const allowed = [".png", ".jpg", ".webp"];
  if (!allowed.includes(ext)) {
    return { ok: false, error: "Image must be PNG, JPG, or WEBP." };
  }
  if (file.size > 5 * 1024 * 1024) {
    return { ok: false, error: "Image must be under 5MB." };
  }

  const folder = "letterhead";
  const uploadDir = path.join(getUploadRoot(), folder);
  const publicDir = path.join(process.cwd(), "public", folder);
  await mkdir(uploadDir, { recursive: true });
  await mkdir(publicDir, { recursive: true });

  const fileName = kind === "signature" ? `digital-signature${ext}` : `company-stamp${ext}`;
  const relativePath = `${folder}/${fileName}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  // Write to uploads (PDF generation) and public (live preview / img tags)
  await writeFile(path.join(uploadDir, fileName), buffer);
  await writeFile(path.join(publicDir, fileName), buffer);

  // Remove alternate extensions so stale previews don't linger
  for (const other of [".png", ".jpg", ".webp"]) {
    if (other === ext) continue;
    const stale = kind === "signature" ? `digital-signature${other}` : `company-stamp${other}`;
    await unlink(path.join(uploadDir, stale)).catch(() => undefined);
    await unlink(path.join(publicDir, stale)).catch(() => undefined);
  }

  await setSetting(kind === "signature" ? SIGNATURE_KEY : STAMP_KEY, relativePath);

  return {
    ok: true,
    path: relativePath,
    url: cacheBustedUrl(relativePath) || publicAssetUrl(relativePath)!,
  };
}

export async function clearSignatureAsset(
  kind: "signature" | "stamp"
): Promise<SignatureAssets> {
  const current = await getSignatureAssets();
  const relativePath = kind === "signature" ? current.signaturePath : current.stampPath;
  await clearSetting(kind === "signature" ? SIGNATURE_KEY : STAMP_KEY);

  const bases =
    kind === "signature"
      ? ["digital-signature.png", "digital-signature.jpg", "digital-signature.webp"]
      : ["company-stamp.png", "company-stamp.jpg", "company-stamp.webp"];

  for (const name of bases) {
    await unlink(path.join(getUploadRoot(), "letterhead", name)).catch(() => undefined);
    await unlink(path.join(process.cwd(), "public", "letterhead", name)).catch(() => undefined);
  }

  if (relativePath) {
    await unlink(path.join(getUploadRoot(), relativePath)).catch(() => undefined);
    await unlink(path.join(process.cwd(), "public", relativePath)).catch(() => undefined);
  }

  return getSignatureAssets();
}

export async function saveSignatoryName(name: string) {
  await setSetting(SIGNATORY_NAME_KEY, name.trim() || "Authorized Signatory");
}

export async function loadImageAsset(
  relativePath?: string | null
): Promise<{ dataUrl: string; format: "PNG" | "JPEG"; widthHint: number; heightHint: number } | null> {
  if (!relativePath) return null;
  const candidates = [
    path.join(getUploadRoot(), relativePath),
    path.join(process.cwd(), "public", relativePath),
    path.join(process.cwd(), "public", "letterhead", path.basename(relativePath)),
  ];

  for (const full of candidates) {
    try {
      const buf = await readFile(full);
      const lower = full.toLowerCase();
      const isPng = lower.endsWith(".png") || buf[0] === 0x89;
      const format = isPng ? ("PNG" as const) : ("JPEG" as const);
      const mime = isPng ? "image/png" : "image/jpeg";
      return {
        dataUrl: `data:${mime};base64,${buf.toString("base64")}`,
        format,
        widthHint: relativePath.includes("stamp") ? 36 : 48,
        heightHint: relativePath.includes("stamp") ? 36 : 22,
      };
    } catch {
      // try next
    }
  }
  return null;
}
