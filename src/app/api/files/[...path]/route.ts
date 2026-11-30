import { createReadStream } from "fs";
import { stat } from "fs/promises";
import path from "path";
import { Readable } from "stream";
import { withAuth, jsonError } from "@/lib/api";
import { resolveUploadPath } from "@/lib/files";

type Ctx =
  | { params: Promise<{ path: string[] }> }
  | { params: { path: string[] } };

export async function GET(_request: Request, ctx: Ctx) {
  return withAuth(async ({ user }) => {
    const params = await Promise.resolve(ctx.params);
    const segments = params.path || [];
    if (!segments.length) return jsonError("File path required", 400);

    // Basic authz: employees may only download under their own employee folder,
    // company docs, or shared letterhead/signature/stamp assets.
    const relative = segments.join("/");
    if (user.role === "EMPLOYEE") {
      const allowedPrefix =
        user.employeeId && relative.startsWith(`employees/${user.employeeId}/`);
      const companyDoc = relative.startsWith("company-documents/");
      const letterheadAsset = relative.startsWith("letterhead/");
      if (!allowedPrefix && !companyDoc && !letterheadAsset) {
        return jsonError("Forbidden", 403);
      }
    }

    try {
      const fullPath = resolveUploadPath(relative);
      const fileStat = await stat(fullPath);
      if (!fileStat.isFile()) return jsonError("Not a file", 404);

      const stream = createReadStream(fullPath);
      const webStream = Readable.toWeb(stream) as ReadableStream;
      const fileName = path.basename(fullPath);
      const ext = path.extname(fileName).toLowerCase();
      const isImage = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(ext);
      const contentType = isImage
        ? ext === ".jpg" || ext === ".jpeg"
          ? "image/jpeg"
          : ext === ".webp"
            ? "image/webp"
            : ext === ".gif"
              ? "image/gif"
              : ext === ".svg"
                ? "image/svg+xml"
                : "image/png"
        : "application/octet-stream";

      return new Response(webStream, {
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(fileStat.size),
          "Content-Disposition": isImage
            ? `inline; filename="${encodeURIComponent(fileName)}"`
            : `attachment; filename="${encodeURIComponent(fileName)}"`,
          ...(isImage ? { "Cache-Control": "private, max-age=60" } : {}),
        },
      });
    } catch {
      return jsonError("File not found", 404);
    }
  });
}
