import { prisma } from "@/lib/prisma";
import { parseResumeText, type ParsedResumeFields } from "@/lib/resume-parser";

type ParsedFull = ParsedResumeFields & {
  primaryTechnologyId: number | null;
  technologyIds: number[];
  matchedTechnologyNames: string[];
};
import { cacheGetOrSet } from "@/lib/server-cache";

export async function buildResumeParsePayload(
  text: string,
  meta: { fileName: string; fileSize: number }
) {
  const technologies = await cacheGetOrSet("ref:technologies:active", () =>
    prisma.technology.findMany({
      where: { deletedAt: null, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    })
  );

  const parsed = parseResumeText(text, technologies);
  return {
    extracted: mapParsedExtracted(parsed),
    meta: {
      fileName: meta.fileName,
      fileSize: meta.fileSize,
      textLength: text.length,
      fieldsFilled: countFilled(parsed),
    },
    ...(await duplicateHint(parsed)),
  };
}

export function mapParsedExtracted(parsed: ParsedFull) {
  return {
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
    technologyIds: parsed.technologyIds.filter((id) => id !== parsed.primaryTechnologyId),
    matchedTechnologyNames: parsed.matchedTechnologyNames,
  };
}

function countFilled(parsed: ParsedFull) {
  return Object.entries(parsed).filter(
    ([k, v]) =>
      !["technologies", "technologyIds", "matchedTechnologyNames", "primaryTechnologyId"].includes(
        k
      ) &&
      v != null &&
      v !== ""
  ).length;
}

async function duplicateHint(parsed: ParsedFull) {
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
  return {
    duplicate,
    warning: duplicate
      ? `A candidate with this ${
          duplicate.email === parsed.email ? "email" : "phone"
        } already exists (${duplicate.fullName}). Review before saving.`
      : null,
  };
}
