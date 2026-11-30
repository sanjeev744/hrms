import { mkdir, writeFile, unlink } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";

const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/jpg",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const ALLOWED_EXT = new Set([".pdf", ".jpg", ".jpeg", ".png", ".doc", ".docx"]);

export function getUploadRoot() {
  return path.join(process.cwd(), process.env.UPLOAD_DIR || "uploads");
}

export function getMaxFileSize() {
  return (Number(process.env.MAX_FILE_SIZE_MB) || 10) * 1024 * 1024;
}

export function validateUpload(file: File) {
  const ext = path.extname(file.name).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) {
    return { ok: false as const, error: "Invalid file type. Allowed: PDF, JPG, PNG, DOC, DOCX." };
  }
  if (file.type && !ALLOWED_MIME.has(file.type) && file.type !== "application/octet-stream") {
    // Some browsers send odd MIME types; still allow by extension
  }
  if (file.size > getMaxFileSize()) {
    return {
      ok: false as const,
      error: `File too large. Max ${process.env.MAX_FILE_SIZE_MB || 10}MB.`,
    };
  }
  return { ok: true as const, ext };
}

export async function saveUpload(file: File, folder: string) {
  const validation = validateUpload(file);
  if (!validation.ok) return validation;

  const dir = path.join(getUploadRoot(), folder);
  await mkdir(dir, { recursive: true });

  const safeName = `${Date.now()}-${randomUUID()}${validation.ext}`;
  const fullPath = path.join(dir, safeName);
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(fullPath, buffer);

  return {
    ok: true as const,
    fileName: file.name,
    filePath: path.join(folder, safeName).replace(/\\/g, "/"),
    fileType: file.type || validation.ext,
    fileSize: file.size,
  };
}

export async function removeUpload(relativePath?: string | null) {
  if (!relativePath) return;
  try {
    await unlink(path.join(getUploadRoot(), relativePath));
  } catch {
    // ignore missing files
  }
}

export function resolveUploadPath(relativePath: string) {
  const root = getUploadRoot();
  const full = path.normalize(path.join(root, relativePath));
  if (!full.startsWith(path.normalize(root))) {
    throw new Error("Invalid file path");
  }
  return full;
}
