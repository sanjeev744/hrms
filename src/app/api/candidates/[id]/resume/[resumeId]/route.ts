import { createReadStream } from "fs";
import { stat } from "fs/promises";
import path from "path";
import { Readable } from "stream";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonError } from "@/lib/api";
import { resolveUploadPath } from "@/lib/files";

type Ctx =
  | { params: Promise<{ id: string; resumeId: string }> }
  | { params: { id: string; resumeId: string } };

function mimeFor(fileName: string, storedType?: string | null) {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".doc") return "application/msword";
  if (ext === ".docx") {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (storedType && storedType !== "application/octet-stream") return storedType;
  return "application/octet-stream";
}

export async function GET(request: Request, ctx: Ctx) {
  return withAuth(async () => {
    const params = await Promise.resolve(ctx.params);
    const candidateId = Number(params.id);
    const resumeId = Number(params.resumeId);
    if (!Number.isFinite(candidateId) || !Number.isFinite(resumeId)) {
      return jsonError("Invalid id", 400);
    }

    const { searchParams } = new URL(request.url);
    const disposition =
      searchParams.get("disposition") === "inline" || searchParams.get("view") === "1"
        ? "inline"
        : "attachment";

    const candidate = await prisma.candidate.findFirst({
      where: { id: candidateId, deletedAt: null },
      select: { id: true },
    });
    if (!candidate) return jsonError("Candidate not found", 404);

    const resume = await prisma.candidateResume.findFirst({
      where: { id: resumeId, candidateId, deletedAt: null },
    });
    if (!resume) return jsonError("Resume not found", 404);

    // Google Drive resumes are never stored on disk — return the link for the client
    // (fetch()+blob cannot usefully follow Drive redirects).
    if (
      resume.storageType === "GOOGLE_DRIVE" ||
      resume.googleDriveUrl ||
      (resume.filePath && resume.filePath.includes("drive.google.com"))
    ) {
      const url = resume.googleDriveUrl || resume.filePath;
      if (!url) return jsonError("Google Drive link missing", 404);
      const accept = request.headers.get("accept") || "";
      // Browser navigation (View in new tab): redirect. XHR/fetch: JSON URL.
      if (accept.includes("text/html") && !accept.includes("application/json")) {
        return Response.redirect(url, 302);
      }
      return Response.json(
        {
          success: true,
          data: {
            storageType: "GOOGLE_DRIVE",
            url,
            fileName: resume.fileName,
          },
        },
        { status: 200 }
      );
    }

    try {
      const fullPath = resolveUploadPath(resume.filePath);
      const fileStat = await stat(fullPath);
      if (!fileStat.isFile()) return jsonError("Resume file missing on server", 404);

      const stream = createReadStream(fullPath);
      const webStream = Readable.toWeb(stream) as ReadableStream;
      const contentType = mimeFor(resume.fileName, resume.fileType);
      const safeName = resume.fileName.replace(/"/g, "");

      return new Response(webStream, {
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(fileStat.size),
          "Content-Disposition": `${disposition}; filename="${encodeURIComponent(safeName)}"`,
          "Cache-Control": "private, max-age=60",
        },
      });
    } catch {
      return jsonError("Resume file not found", 404);
    }
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
