import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { saveUpload } from "@/lib/files";

type Ctx = { params: { id: string } };

export async function POST(request: Request, ctx: Ctx) {
  return withAuth(async () => {
    const candidateId = Number(ctx.params.id);
    const candidate = await prisma.candidate.findFirst({
      where: { id: candidateId, deletedAt: null },
    });
    if (!candidate) return jsonError("Candidate not found", 404);

    const form = await request.formData();
    const file = form.get("file");
    const isFile =
      !!file &&
      typeof file === "object" &&
      typeof (file as File).arrayBuffer === "function" &&
      typeof (file as File).size === "number" &&
      (file as File).size > 0;
    if (!isFile) return jsonError("File is required", 400);

    const saved = await saveUpload(file as File, `resumes/${candidateId}`);
    if (!saved.ok) return jsonError(saved.error, 400);

    const latest = await prisma.candidateResume.findFirst({
      where: { candidateId, deletedAt: null },
      orderBy: { version: "desc" },
    });

    const resume = await prisma.$transaction(async (tx) => {
      await tx.candidateResume.updateMany({
        where: { candidateId, isCurrent: true },
        data: { isCurrent: false },
      });

      return tx.candidateResume.create({
        data: {
          candidateId,
          fileName: saved.fileName,
          filePath: saved.filePath,
          fileType: saved.fileType,
          fileSize: saved.fileSize,
          version: (latest?.version || 0) + 1,
          isCurrent: true,
        },
      });
    });

    return jsonOk(resume, 201);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
