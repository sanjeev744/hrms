import { prisma } from "@/lib/prisma";
import { generateCandidateCode } from "@/lib/employee-id";
import { extractTextFromResume } from "@/lib/resume-parser";
import { buildResumeParsePayload } from "@/lib/resume-parse-response";
import {
  downloadDriveResume,
  driveViewUrl,
  getGoogleDriveConfig,
  googleDrivePublicView,
  listResumeFilesInFolder,
  saveGoogleDriveConfig,
} from "@/lib/google-drive";

export type DriveSyncResult = {
  scanned: number;
  imported: number;
  skipped: number;
  duplicates: number;
  errors: Array<{ fileId: string; fileName: string; error: string }>;
  lastSyncAt: string;
};

/**
 * Scan configured Drive folder, import new resumes as PENDING_REVIEW.
 * Never writes resume binaries to disk — only Drive link + extracted fields.
 */
export async function syncGoogleDriveResumes(options?: {
  folderId?: string;
  force?: boolean;
}): Promise<DriveSyncResult> {
  const config = await getGoogleDriveConfig();
  if (!config.enabled && !options?.force) {
    throw new Error("Google Drive sync is disabled. Enable it under Settings → Google Drive.");
  }
  if (!config.refreshToken && !config.accessToken && !config.apiKey) {
    throw new Error(
      "Google Drive is not connected. Save an API key or click Connect Google Drive under Settings → Google Drive Integration."
    );
  }

  const files = await listResumeFilesInFolder(options?.folderId);
  const errors: DriveSyncResult["errors"] = [];
  let imported = 0;
  let skipped = 0;
  let duplicates = 0;
  /** Cap new imports per run so Sync Now returns instead of hanging for hours. */
  const MAX_IMPORTS_PER_RUN = 20;
  const FILE_TIMEOUT_MS = 60_000;
  let hitBatchLimit = false;

  async function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`${label} timed out after ${FILE_TIMEOUT_MS / 1000}s`)),
            FILE_TIMEOUT_MS
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (imported >= MAX_IMPORTS_PER_RUN) {
      hitBatchLimit = true;
      break;
    }
    try {
      if (i % 5 === 0) {
        await saveGoogleDriveConfig({
          lastSyncStatus: "syncing",
          lastSyncMessage: `Syncing… ${i + 1}/${files.length} (imported ${imported})`,
        }).catch(() => undefined);
      }

      const existingByDrive = await prisma.candidate.findFirst({
        where: { googleDriveFileId: file.id, deletedAt: null },
        select: { id: true },
      });
      if (existingByDrive) {
        skipped += 1;
        continue;
      }

      const downloaded = await withTimeout(
        downloadDriveResume(file.id),
        `Download ${file.name}`
      );
      const extracted = await withTimeout(
        extractTextFromResume(downloaded.buffer, downloaded.fileName),
        `Parse ${file.name}`
      );
      if ("error" in extracted) {
        errors.push({ fileId: file.id, fileName: file.name, error: extracted.error });
        continue;
      }

      const payload = await buildResumeParsePayload(extracted.text, {
        fileName: downloaded.fileName,
        fileSize: downloaded.buffer.length,
      });
      const ex = payload.extracted;

      // Prefer email; fall back to placeholder so HR can fix during review
      const email =
        (ex.email || "").toLowerCase() ||
        `pending.${file.id.toLowerCase()}@drive-import.local`;
      const fullName = (ex.fullName || "").trim() || file.name.replace(/\.[^.]+$/, "");

      if (ex.email || ex.phone) {
        const dup = await prisma.candidate.findFirst({
          where: {
            deletedAt: null,
            OR: [
              ...(ex.email ? [{ email: ex.email.toLowerCase() }] : []),
              ...(ex.phone ? [{ phone: ex.phone }] : []),
            ],
          },
          select: { id: true },
        });
        if (dup) {
          duplicates += 1;
          // Still record Drive file id on existing candidate if missing (prevents re-import)
          await prisma.candidate.updateMany({
            where: { id: dup.id, googleDriveFileId: null },
            data: {
              googleDriveFileId: file.id,
              googleDriveUrl: file.webViewLink || driveViewUrl(file.id),
            },
          });
          continue;
        }
      }

      const candidateCode = await generateCandidateCode();
      const primaryId = ex.primaryTechnologyId ?? null;
      const techIds = [
        ...(primaryId ? [primaryId] : []),
        ...((ex.technologyIds as number[]) || []).filter((id) => id !== primaryId),
      ];
      const driveUrl = file.webViewLink || driveViewUrl(file.id);

      await prisma.candidate.create({
        data: {
          candidateCode,
          fullName,
          email,
          phone: ex.phone || null,
          primaryTechnologyId: primaryId,
          additionalSkills: ex.additionalSkills || null,
          totalExperience: ex.totalExperience ?? null,
          education: ex.education || null,
          currentCompany: ex.currentCompany || null,
          currentDesignation: ex.currentDesignation || null,
          currentLocation: ex.currentLocation || null,
          noticePeriodDays: ex.noticePeriodDays ?? null,
          currentSalary: ex.currentSalary ?? null,
          expectedSalary: ex.expectedSalary ?? null,
          applicationSource: "Google Drive Sync",
          hrRemarks: `Imported from Google Drive folder. Original file: ${file.name}`,
          status: "PENDING_REVIEW",
          googleDriveFileId: file.id,
          googleDriveUrl: driveUrl,
          technologies: techIds.length
            ? { create: techIds.map((technologyId) => ({ technologyId })) }
            : undefined,
          resumes: {
            create: {
              fileName: downloaded.fileName,
              filePath: driveUrl,
              fileType: downloaded.mimeType || "application/octet-stream",
              fileSize: downloaded.buffer.length,
              version: 1,
              isCurrent: true,
              storageType: "GOOGLE_DRIVE",
              googleDriveFileId: file.id,
              googleDriveUrl: driveUrl,
            },
          },
        },
      });
      imported += 1;
    } catch (err) {
      errors.push({
        fileId: file.id,
        fileName: file.name,
        error: err instanceof Error ? err.message : "Import failed",
      });
    }
  }

  const lastSyncAt = new Date().toISOString();
  const hasErrors = errors.length > 0;
  let message = hasErrors
    ? `Sync finished with ${errors.length} error(s). Imported ${imported}, skipped ${skipped}.`
    : imported > 0
      ? `Imported ${imported} new resume(s). ${skipped} already synced.`
      : `No new resumes. Scanned ${files.length}, skipped ${skipped}.`;
  if (hitBatchLimit) {
    message += ` Batch limit reached (${MAX_IMPORTS_PER_RUN} new imports). Click Sync Now again for remaining files.`;
  }

  const prev = await getGoogleDriveConfig();
  await saveGoogleDriveConfig({
    lastSyncAt,
    lastSyncStatus: hasErrors && imported === 0 ? "error" : "success",
    lastSyncMessage: message,
    lastSyncScanned: files.length,
    lastSyncImported: imported,
    lastSyncSkipped: skipped,
    lastSyncDuplicates: duplicates,
    totalImported: (prev.totalImported || 0) + imported,
    lastSyncErrors: errors.slice(0, 20),
  });

  return {
    scanned: files.length,
    imported,
    skipped,
    duplicates,
    errors,
    lastSyncAt,
  };
}

export async function markDriveSyncRunning() {
  await saveGoogleDriveConfig({
    lastSyncAt: new Date().toISOString(),
    lastSyncStatus: "syncing",
    lastSyncMessage: "Synchronization in progress…",
  });
}

export async function markDriveSyncFailed(error: string) {
  await saveGoogleDriveConfig({
    lastSyncAt: new Date().toISOString(),
    lastSyncStatus: "error",
    lastSyncMessage: error,
    lastSyncErrors: [{ fileId: "", fileName: "(sync)", error }],
  });
}

/** Clear interrupted syncs left as "syncing" after a crash/kill. */
async function clearStaleSyncing(config: Awaited<ReturnType<typeof getGoogleDriveConfig>>) {
  if (config.lastSyncStatus !== "syncing") return config;
  const last = config.lastSyncAt ? Date.parse(config.lastSyncAt) : 0;
  // If never stamped, or older than 2 minutes, treat as interrupted
  if (!last || Date.now() - last > 2 * 60_000) {
    await saveGoogleDriveConfig({
      lastSyncStatus: "idle",
      lastSyncMessage: "Previous sync was interrupted. Use Test Connection or Sync Now.",
    });
    return getGoogleDriveConfig();
  }
  return config;
}

/** Live counts for the Settings status panel. */
export async function getGoogleDriveSyncStats() {
  let config = await getGoogleDriveConfig();
  config = await clearStaleSyncing(config);
  const [totalFromDrive, pendingReview] = await Promise.all([
    prisma.candidate.count({
      where: { deletedAt: null, googleDriveFileId: { not: null } },
    }),
    prisma.candidate.count({
      where: { deletedAt: null, status: "PENDING_REVIEW", googleDriveFileId: { not: null } },
    }),
  ]);

  return {
    ...googleDrivePublicView(config),
    candidatesFromDrive: totalFromDrive,
    pendingReview,
    totalImported: Math.max(config.totalImported, totalFromDrive),
  };
}

/** Returns true if auto-sync should run based on interval. */
export async function shouldAutoSyncNow(): Promise<boolean> {
  const config = await getGoogleDriveConfig();
  if (!config.enabled || !config.autoSync) return false;
  if (!config.folderId && !config.folderUrl) return false;
  if (!config.refreshToken && !config.accessToken && !config.apiKey) return false;
  if (!config.lastSyncAt) return true;
  const last = Date.parse(config.lastSyncAt);
  if (!Number.isFinite(last)) return true;
  const mins = config.syncIntervalMinutes || 15;
  return Date.now() - last >= mins * 60_000;
}
