import { z } from "zod";
import { withAuth, jsonOk, jsonError, getClientIp } from "@/lib/api";
import { canGenerateDocuments, canManageLetterhead } from "@/lib/permissions";
import { createAuditLog } from "@/lib/audit";
import {
  clearSignatureAsset,
  getSignatureAssets,
  isUploadBlob,
  saveSignatureAsset,
  saveSignatoryName,
} from "@/lib/signature-assets";

function canEdit(user: { role: string }) {
  return canManageLetterhead(user as never) || canGenerateDocuments(user as never);
}

export async function GET() {
  return withAuth(async ({ user }) => {
    if (!canGenerateDocuments(user) && user.role !== "SUPER_ADMIN") {
      return jsonError("Forbidden", 403);
    }
    return jsonOk(await getSignatureAssets());
  });
}

const metaSchema = z.object({
  signatoryName: z.string().min(1).max(150).optional(),
  clearSignature: z.boolean().optional(),
  clearStamp: z.boolean().optional(),
});

function truthyFlag(value: FormDataEntryValue | null) {
  if (value == null) return false;
  const raw = String(value).trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

async function handleMultipart(request: Request, userId: number) {
  const form = await request.formData();
  const signatoryName = String(form.get("signatoryName") || "").trim();
  const signature = form.get("signature");
  const stamp = form.get("stamp");
  const clearSignature = truthyFlag(form.get("clearSignature"));
  const clearStamp = truthyFlag(form.get("clearStamp"));

  if (signatoryName) await saveSignatoryName(signatoryName);

  if (clearSignature) {
    await clearSignatureAsset("signature");
  } else if (isUploadBlob(signature)) {
    const saved = await saveSignatureAsset("signature", signature);
    if (!saved.ok) return jsonError(saved.error, 400);
  }

  if (clearStamp) {
    await clearSignatureAsset("stamp");
  } else if (isUploadBlob(stamp)) {
    const saved = await saveSignatureAsset("stamp", stamp);
    if (!saved.ok) return jsonError(saved.error, 400);
  }

  const assets = await getSignatureAssets();
  await createAuditLog({
    userId,
    action: "UPDATE_SIGNATURE_ASSETS",
    entityType: "CompanySetting",
    details: {
      hasSignature: Boolean(assets.signaturePath),
      hasStamp: Boolean(assets.stampPath),
      signatoryName: assets.signatoryName,
      clearedSignature: clearSignature,
      clearedStamp: clearStamp,
    },
    ipAddress: getClientIp(request),
  });
  return jsonOk(assets);
}

async function handleJson(request: Request) {
  const body = metaSchema.parse(await request.json());
  if (body.signatoryName) await saveSignatoryName(body.signatoryName);
  if (body.clearSignature) await clearSignatureAsset("signature");
  if (body.clearStamp) await clearSignatureAsset("stamp");
  return jsonOk(await getSignatureAssets());
}

async function mutate(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canEdit(user)) return jsonError("Forbidden", 403);

    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      return handleMultipart(request, user.id);
    }
    return handleJson(request);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}

/** Prefer POST for multipart uploads (most reliable across browsers/proxies). */
export async function POST(request: Request) {
  return mutate(request);
}

export async function PUT(request: Request) {
  return mutate(request);
}

export async function DELETE(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canEdit(user)) return jsonError("Forbidden", 403);

    const { searchParams } = new URL(request.url);
    const kind = searchParams.get("kind");
    if (kind !== "signature" && kind !== "stamp") {
      return jsonError("kind must be signature or stamp", 400);
    }

    const assets = await clearSignatureAsset(kind);
    await createAuditLog({
      userId: user.id,
      action: "CLEAR_SIGNATURE_ASSET",
      entityType: "CompanySetting",
      details: { kind },
      ipAddress: getClientIp(request),
    });
    return jsonOk(assets);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
