import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { extractTextFromResume, parseResumeText } from "@/lib/resume-parser";
import { cacheGetOrSet } from "@/lib/server-cache";

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED_EXT = [".pdf", ".doc", ".docx"];

function isUploadFile(value: unknown): value is File {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as File).arrayBuffer === "function" &&
    typeof (value as File).size === "number"
  );
}

export async function POST(request: Request) {
  return withAuth(async () => {
    const contentType = request.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return jsonError("multipart/form-data required", 400);
    }

    const form = await request.formData();
    const file = form.get("file") ?? form.get("resume");
    if (!isUploadFile(file) || file.size <= 0) {
      return jsonError("Resume file is required (PDF, DOC, or DOCX)", 400);
    }
    if (file.size > MAX_BYTES) {
      return jsonError("Resume must be under 8MB", 400);
    }

    const fileName = (file.name || "resume.pdf").trim();
    const ext = fileName.includes(".")
      ? `.${fileName.split(".").pop()!.toLowerCase()}`
      : "";
    if (!ALLOWED_EXT.includes(ext)) {
      return jsonError("Unsupported file type. Upload PDF, DOC, or DOCX.", 400);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const extracted = await extractTextFromResume(buffer, fileName);
    if ("error" in extracted) {
      return jsonError(extracted.error, 422);
    }

    const technologies = await cacheGetOrSet("ref:technologies:active", () =>
      prisma.technology.findMany({
        where: { deletedAt: null, isActive: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    );

    const parsed = parseResumeText(extracted.text, technologies);

    // Soft duplicate hint (does not block — save will enforce)
    let duplicate: { id: number; fullName: string; email: string; phone: string | null } | null =
      null;
    if (parsed.email || parsed.phone) {
      const dup = await prisma.candidate.findFirst({
        where: {
          deletedAt: null,
          OR: [
            ...(parsed.email ? [{ email: parsed.email }] : []),
            ...(parsed.phone ? [{ phone: parsed.phone }] : []),
          ],
        },
        select: { id: true, fullName: true, email: true, phone: true },
      });
      if (dup) duplicate = dup;
    }

    return jsonOk({
      extracted: {
        fullName: parsed.fullName,
        email: parsed.email,
        phone: parsed.phone,
        additionalSkills: parsed.skills,
        totalExperience: parsed.totalExperience,
        education: parsed.education,
        currentCompany: parsed.currentCompany,
        currentDesignation: parsed.currentDesignation,
        currentLocation: parsed.currentLocation,
        noticePeriodDays: parsed.noticePeriodDays,
        currentSalary: parsed.currentSalary,
        expectedSalary: parsed.expectedSalary,
        primaryTechnologyId: parsed.primaryTechnologyId,
        technologyIds: parsed.technologyIds.filter(
          (id) => id !== parsed.primaryTechnologyId
        ),
        matchedTechnologyNames: parsed.matchedTechnologyNames,
      },
      meta: {
        fileName,
        fileSize: file.size,
        textLength: extracted.text.length,
        fieldsFilled: Object.entries(parsed).filter(
          ([k, v]) =>
            !["technologies", "technologyIds", "matchedTechnologyNames", "primaryTechnologyId"].includes(
              k
            ) &&
            v != null &&
            v !== ""
        ).length,
      },
      duplicate,
      warning: duplicate
        ? `A candidate with this ${
            duplicate.email === parsed.email ? "email" : "phone"
          } already exists (${duplicate.fullName}). Review before saving.`
        : null,
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
