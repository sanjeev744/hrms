import { z } from "zod";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { downloadDriveResume } from "@/lib/google-drive";
import { extractTextFromResume } from "@/lib/resume-parser";
import { buildResumeParsePayload } from "@/lib/resume-parse-response";

const bodySchema = z.object({
  driveUrl: z.string().min(5),
});

export async function POST(request: Request) {
  return withAuth(async () => {
    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("A Google Drive resume link is required", 400, parsed.error.flatten());
    }

    try {
      const file = await downloadDriveResume(parsed.data.driveUrl.trim());
      const extracted = await extractTextFromResume(file.buffer, file.fileName);
      if ("error" in extracted) {
        return jsonError(extracted.error, 422);
      }

      const payload = await buildResumeParsePayload(extracted.text, {
        fileName: file.fileName,
        fileSize: file.buffer.length,
      });

      return jsonOk({
        ...payload,
        drive: {
          fileId: file.fileId,
          fileName: file.fileName,
          mimeType: file.mimeType,
          webViewLink: file.webViewLink,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to fetch resume from Google Drive";
      const status =
        /invalid google drive link/i.test(message)
          ? 400
          : /unable to access|not connected|not configured/i.test(message)
            ? 403
            : /only pdf|under 8mb|empty|unsupported/i.test(message)
              ? 422
              : 400;
      return jsonError(message, status);
    }
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
