import { google } from "googleapis";
import { prisma } from "@/lib/prisma";

export type DriveSyncError = { fileId: string; fileName: string; error: string };

export type GoogleDriveConfig = {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  apiKey: string;
  folderId: string;
  folderUrl: string;
  autoSync: boolean;
  syncIntervalMinutes: number;
  accessToken: string;
  refreshToken: string;
  tokenExpiry: string | null;
  connectedEmail: string;
  lastSyncAt: string | null;
  /** idle | syncing | success | error */
  lastSyncStatus: "idle" | "syncing" | "success" | "error";
  lastSyncMessage: string;
  lastSyncScanned: number;
  lastSyncImported: number;
  lastSyncSkipped: number;
  lastSyncDuplicates: number;
  /** Lifetime imports via Drive folder sync */
  totalImported: number;
  lastSyncErrors: DriveSyncError[];
};

const SETTING_KEY = "google_drive_config";

const RESUME_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const RESUME_EXT = [".pdf", ".doc", ".docx"];

function looksLikeGoogleApiKey(value: string): boolean {
  return /^AIza[0-9A-Za-z_-]{20,}$/.test((value || "").trim());
}

function looksLikeOAuthClientId(value: string): boolean {
  return /\.apps\.googleusercontent\.com$/i.test((value || "").trim());
}

/**
 * Users often paste the API key into OAuth Client ID (and vice versa).
 * Normalize before save/read so Drive sync uses the correct credential.
 */
export function normalizeGoogleDriveCredentials(input: {
  clientId?: string;
  apiKey?: string;
}): { clientId: string; apiKey: string; swapped: boolean } {
  const clientId = (input.clientId || "").trim();
  const apiKey = (input.apiKey || "").trim();

  // Classic swap: API key in Client ID, OAuth client id in API key
  if (looksLikeGoogleApiKey(clientId) && looksLikeOAuthClientId(apiKey)) {
    return { clientId: apiKey, apiKey: clientId, swapped: true };
  }

  // Client ID field still has an API key while API key field is already correct
  if (looksLikeGoogleApiKey(clientId) && looksLikeGoogleApiKey(apiKey)) {
    return { clientId: "", apiKey, swapped: true };
  }

  // API key pasted into Client ID only
  if (looksLikeGoogleApiKey(clientId) && !looksLikeGoogleApiKey(apiKey)) {
    return { clientId: "", apiKey: clientId, swapped: true };
  }

  // OAuth client id pasted into API key field
  if (looksLikeOAuthClientId(apiKey) && !looksLikeGoogleApiKey(apiKey)) {
    return {
      clientId: looksLikeOAuthClientId(clientId) ? clientId : apiKey,
      apiKey: "",
      swapped: true,
    };
  }

  return { clientId, apiKey, swapped: false };
}

function envDefaults(): GoogleDriveConfig {
  const appUrl = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(
    /\/$/,
    ""
  );
  return {
    enabled: String(process.env.GOOGLE_DRIVE_ENABLED || "").toLowerCase() === "true",
    clientId: process.env.GOOGLE_DRIVE_CLIENT_ID || "",
    clientSecret: process.env.GOOGLE_DRIVE_CLIENT_SECRET || "",
    redirectUri:
      process.env.GOOGLE_DRIVE_REDIRECT_URI ||
      `${appUrl}/api/integrations/google-drive/oauth/callback`,
    apiKey: process.env.GOOGLE_DRIVE_API_KEY || "",
    folderId: "",
    folderUrl: "",
    autoSync: true,
    syncIntervalMinutes: 15,
    accessToken: "",
    refreshToken: "",
    tokenExpiry: null,
    connectedEmail: "",
    lastSyncAt: null,
    lastSyncStatus: "idle",
    lastSyncMessage: "",
    lastSyncScanned: 0,
    lastSyncImported: 0,
    lastSyncSkipped: 0,
    lastSyncDuplicates: 0,
    totalImported: 0,
    lastSyncErrors: [],
  };
}

function unwrapSetting(value: unknown): Partial<GoogleDriveConfig> {
  if (!value || typeof value !== "object") return {};
  if ("value" in (value as object)) {
    const inner = (value as { value: unknown }).value;
    if (inner && typeof inner === "object") return inner as Partial<GoogleDriveConfig>;
  }
  return value as Partial<GoogleDriveConfig>;
}

export async function getGoogleDriveConfig(): Promise<GoogleDriveConfig> {
  const defaults = envDefaults();
  const row = await prisma.companySetting.findUnique({ where: { key: SETTING_KEY } });
  if (!row) return defaults;
  const stored = unwrapSetting(row.value);
  const folderUrl = (stored.folderUrl || "").trim();
  const rawFolderId = (stored.folderId || "").trim();
  const folderId =
    extractDriveId(rawFolderId) || extractDriveId(folderUrl) || rawFolderId;
  const normalized = normalizeGoogleDriveCredentials({
    clientId: stored.clientId || defaults.clientId,
    apiKey: stored.apiKey || defaults.apiKey,
  });
  return {
    enabled: stored.enabled ?? defaults.enabled,
    clientId: normalized.clientId,
    clientSecret: (stored.clientSecret || defaults.clientSecret).trim(),
    redirectUri: (stored.redirectUri || defaults.redirectUri).trim(),
    apiKey: normalized.apiKey,
    folderId,
    folderUrl,
    autoSync: stored.autoSync ?? defaults.autoSync,
    syncIntervalMinutes: Number(stored.syncIntervalMinutes || defaults.syncIntervalMinutes) || 15,
    accessToken: stored.accessToken || "",
    refreshToken: stored.refreshToken || "",
    tokenExpiry: stored.tokenExpiry || null,
    connectedEmail: stored.connectedEmail || "",
    lastSyncAt: stored.lastSyncAt || null,
    lastSyncStatus: stored.lastSyncStatus || "idle",
    lastSyncMessage: stored.lastSyncMessage || "",
    lastSyncScanned: Number(stored.lastSyncScanned || 0) || 0,
    lastSyncImported: Number(stored.lastSyncImported || 0) || 0,
    lastSyncSkipped: Number(stored.lastSyncSkipped || 0) || 0,
    lastSyncDuplicates: Number(stored.lastSyncDuplicates || 0) || 0,
    totalImported: Number(stored.totalImported || 0) || 0,
    lastSyncErrors: Array.isArray(stored.lastSyncErrors)
      ? (stored.lastSyncErrors as DriveSyncError[]).slice(0, 20)
      : [],
  };
}

export async function saveGoogleDriveConfig(
  input: Partial<GoogleDriveConfig> & { clearTokens?: boolean }
): Promise<GoogleDriveConfig> {
  const current = await getGoogleDriveConfig();
  const rawClientId = (input.clientId ?? current.clientId).trim();
  // Keep existing API key when the password field is left blank on save
  const rawApiKey =
    input.apiKey !== undefined && input.apiKey.trim()
      ? input.apiKey.trim()
      : current.apiKey;
  const normalized = normalizeGoogleDriveCredentials({
    clientId: rawClientId,
    apiKey: rawApiKey,
  });

  const next: GoogleDriveConfig = {
    enabled: input.enabled ?? current.enabled,
    clientId: normalized.clientId,
    clientSecret:
      input.clientSecret && input.clientSecret.trim()
        ? input.clientSecret.trim()
        : current.clientSecret,
    redirectUri: (input.redirectUri ?? current.redirectUri).trim(),
    apiKey: normalized.apiKey,
    folderId: input.folderId !== undefined ? input.folderId.trim() : current.folderId,
    folderUrl: input.folderUrl !== undefined ? input.folderUrl.trim() : current.folderUrl,
    autoSync: input.autoSync ?? current.autoSync,
    syncIntervalMinutes:
      Number(input.syncIntervalMinutes ?? current.syncIntervalMinutes) || 15,
    accessToken: input.clearTokens ? "" : input.accessToken ?? current.accessToken,
    refreshToken: input.clearTokens ? "" : input.refreshToken ?? current.refreshToken,
    tokenExpiry: input.clearTokens ? null : input.tokenExpiry ?? current.tokenExpiry,
    connectedEmail: input.clearTokens
      ? ""
      : input.connectedEmail ?? current.connectedEmail,
    lastSyncAt: input.lastSyncAt !== undefined ? input.lastSyncAt : current.lastSyncAt,
    lastSyncStatus: input.lastSyncStatus ?? current.lastSyncStatus,
    lastSyncMessage:
      input.lastSyncMessage !== undefined ? input.lastSyncMessage : current.lastSyncMessage,
    lastSyncScanned:
      input.lastSyncScanned !== undefined ? input.lastSyncScanned : current.lastSyncScanned,
    lastSyncImported:
      input.lastSyncImported !== undefined ? input.lastSyncImported : current.lastSyncImported,
    lastSyncSkipped:
      input.lastSyncSkipped !== undefined ? input.lastSyncSkipped : current.lastSyncSkipped,
    lastSyncDuplicates:
      input.lastSyncDuplicates !== undefined
        ? input.lastSyncDuplicates
        : current.lastSyncDuplicates,
    totalImported:
      input.totalImported !== undefined ? input.totalImported : current.totalImported,
    lastSyncErrors:
      input.lastSyncErrors !== undefined ? input.lastSyncErrors : current.lastSyncErrors,
  };

  // Always re-derive folder id when a folder URL/id string is provided
  if (next.folderUrl) {
    const id = extractDriveId(next.folderUrl);
    if (id) next.folderId = id;
  } else if (next.folderId) {
    const id = extractDriveId(next.folderId);
    if (id) next.folderId = id;
  }

  await prisma.companySetting.upsert({
    where: { key: SETTING_KEY },
    create: { key: SETTING_KEY, value: next as object },
    update: { value: next as object },
  });

  return next;
}

export function googleDrivePublicView(config: GoogleDriveConfig) {
  const oauthConnected = Boolean(config.refreshToken || config.accessToken);
  const hasApiKey = Boolean(config.apiKey);
  // Treat API key as a valid connection for sync UI (OAuth still preferred on production).
  const connected = oauthConnected || hasApiKey;
  const connectionType = oauthConnected ? "oauth" : hasApiKey ? "api_key" : "none";
  // Ready when folder is set and either OAuth is connected or an API key exists.
  // Production hosts often need OAuth; API-key-only may hit "DriveFiles.List are blocked".
  const ready =
    config.enabled &&
    Boolean(config.folderId || config.folderUrl) &&
    connected;

  return {
    enabled: config.enabled,
    clientId: config.clientId,
    hasClientSecret: Boolean(config.clientSecret),
    redirectUri: config.redirectUri,
    hasApiKey,
    folderId: config.folderId,
    folderUrl: config.folderUrl,
    autoSync: config.autoSync,
    syncIntervalMinutes: config.syncIntervalMinutes,
    connected,
    oauthConnected,
    connectionType,
    connectedEmail:
      config.connectedEmail ||
      (hasApiKey && !oauthConnected ? "Connected via API key" : ""),
    ready,
    /** True when only an API key is set (may fail on production with "List are blocked"). */
    apiKeyOnly: hasApiKey && !oauthConnected,
    lastSyncAt: config.lastSyncAt,
    lastSyncStatus: config.lastSyncStatus,
    lastSyncMessage: config.lastSyncMessage,
    lastSyncScanned: config.lastSyncScanned,
    lastSyncImported: config.lastSyncImported,
    lastSyncSkipped: config.lastSyncSkipped,
    lastSyncDuplicates: config.lastSyncDuplicates,
    totalImported: config.totalImported,
    lastSyncErrors: config.lastSyncErrors,
  };
}

/** Extract file or folder ID from common Google Drive URL shapes. */
export function extractDriveId(input: string): string | null {
  const raw = (input || "").trim();
  if (!raw) return null;
  if (/^[a-zA-Z0-9_-]{10,}$/.test(raw) && !raw.includes("/") && !raw.includes(" ")) {
    return raw;
  }
  try {
    const url = new URL(raw);
    const idParam = url.searchParams.get("id");
    if (idParam) return idParam;

    // Folder links: https://drive.google.com/drive/folders/FOLDER_ID
    // Also: /drive/u/0/folders/FOLDER_ID
    const folderMatch = url.pathname.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
    if (folderMatch?.[1]) return folderMatch[1];

    // File / Docs links: /file/d/ID, /document/d/ID, etc.
    const pathMatch = url.pathname.match(
      /\/(?:file|document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]{10,})/
    );
    if (pathMatch?.[1]) return pathMatch[1];
  } catch {
    /* not a URL */
  }
  const folderLoose = raw.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderLoose?.[1]) return folderLoose[1];
  const loose = raw.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  return loose?.[1] || null;
}

export function driveViewUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${fileId}/view`;
}

function createOAuthClient(config: GoogleDriveConfig) {
  if (!config.clientId || !config.clientSecret) {
    throw new Error(
      "Google Drive OAuth is not configured. Add Client ID and Client Secret under Settings → Google Drive."
    );
  }
  const client = new google.auth.OAuth2(
    config.clientId,
    config.clientSecret,
    config.redirectUri
  );
  if (config.refreshToken || config.accessToken) {
    client.setCredentials({
      access_token: config.accessToken || undefined,
      refresh_token: config.refreshToken || undefined,
      expiry_date: config.tokenExpiry ? Date.parse(config.tokenExpiry) : undefined,
    });
  }
  return client;
}

export function getGoogleOAuthAuthUrl(config: GoogleDriveConfig, state?: string): string {
  const client = createOAuthClient(config);
  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/drive.readonly",
      "https://www.googleapis.com/auth/userinfo.email",
    ],
    state: state || "hr_drive",
  });
}

export async function exchangeGoogleOAuthCode(code: string, redirectUriOverride?: string) {
  const config = await getGoogleDriveConfig();
  const redirectUri = (redirectUriOverride || config.redirectUri || "").trim();
  if (redirectUri && redirectUri !== config.redirectUri) {
    await saveGoogleDriveConfig({ redirectUri });
  }
  const client = createOAuthClient({
    ...config,
    redirectUri: redirectUri || config.redirectUri,
  });
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  let email = "";
  try {
    const oauth2 = google.oauth2({ version: "v2", auth: client });
    const me = await oauth2.userinfo.get();
    email = me.data.email || "";
  } catch {
    /* optional */
  }

  await saveGoogleDriveConfig({
    accessToken: tokens.access_token || "",
    refreshToken: tokens.refresh_token || config.refreshToken,
    tokenExpiry: tokens.expiry_date ? new Date(tokens.expiry_date).toISOString() : null,
    connectedEmail: email,
    enabled: true,
    redirectUri: redirectUri || config.redirectUri,
  });

  return { email };
}

async function getAuthedDrive() {
  const config = await getGoogleDriveConfig();
  if (!config.refreshToken && !config.accessToken) {
    throw new Error(
      "Google Drive is not connected. Connect an account under Settings → Google Drive for private files."
    );
  }
  const auth = createOAuthClient(config);
  auth.on("tokens", async (tokens) => {
    await saveGoogleDriveConfig({
      accessToken: tokens.access_token || config.accessToken,
      refreshToken: tokens.refresh_token || config.refreshToken,
      tokenExpiry: tokens.expiry_date
        ? new Date(tokens.expiry_date).toISOString()
        : config.tokenExpiry,
    }).catch(() => undefined);
  });
  return { drive: google.drive({ version: "v3", auth }), config };
}

function extFromNameOrMime(name: string, mimeType?: string | null): string {
  const lower = name.toLowerCase();
  for (const ext of RESUME_EXT) {
    if (lower.endsWith(ext)) return ext;
  }
  if (mimeType === "application/pdf") return ".pdf";
  if (mimeType === "application/msword") return ".doc";
  if (
    mimeType ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return ".docx";
  }
  return "";
}

function isResumeFile(name: string, mimeType?: string | null): boolean {
  const ext = extFromNameOrMime(name, mimeType);
  if (RESUME_EXT.includes(ext)) return true;
  return Boolean(mimeType && RESUME_MIME.has(mimeType));
}

/**
 * Download a Drive file into memory only (never written to disk).
 * Tries public/API-key access first, then OAuth for private files.
 */
export async function downloadDriveResume(driveUrlOrId: string): Promise<{
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  fileId: string;
  webViewLink: string;
}> {
  const fileId = extractDriveId(driveUrlOrId);
  if (!fileId) {
    throw new Error(
      "Invalid Google Drive link. Paste a file link like https://drive.google.com/file/d/FILE_ID/view"
    );
  }

  const config = await getGoogleDriveConfig();

  // 1) Try OAuth if connected (works for private + shared)
  if (config.refreshToken || config.accessToken) {
    try {
      const { drive } = await getAuthedDrive();
      const meta = await drive.files.get({
        fileId,
        fields: "id,name,mimeType,size,webViewLink",
        supportsAllDrives: true,
      });
      const fileName = meta.data.name || `resume-${fileId}.pdf`;
      const mimeType = meta.data.mimeType || "application/octet-stream";
      if (!isResumeFile(fileName, mimeType)) {
        throw new Error("Only PDF, DOC, or DOCX resume files are supported.");
      }
      const res = await drive.files.get(
        { fileId, alt: "media", supportsAllDrives: true },
        { responseType: "arraybuffer" }
      );
      const buffer = Buffer.from(res.data as ArrayBuffer);
      if (!buffer.length) throw new Error("Downloaded file is empty.");
      if (buffer.length > 8 * 1024 * 1024) {
        throw new Error("Resume must be under 8MB.");
      }
      return {
        buffer,
        fileName,
        mimeType,
        fileId,
        webViewLink: meta.data.webViewLink || driveViewUrl(fileId),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Drive download failed";
      // Fall through to public download for shareable links if OAuth fails on scope/auth
      if (
        !/invalid|not configured|not connected|Only PDF|under 8MB|empty/i.test(msg)
      ) {
        // continue to public attempt
      } else if (/Only PDF|under 8MB|empty|Invalid Google/i.test(msg)) {
        throw err;
      }
    }
  }

  // 2) API key (if set)
  if (config.apiKey) {
    try {
      const metaRes = await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          fileId
        )}?fields=id,name,mimeType,webViewLink&key=${encodeURIComponent(config.apiKey)}`,
        undefined,
        20_000
      );
      if (metaRes.ok) {
        const meta = (await metaRes.json()) as {
          name?: string;
          mimeType?: string;
          webViewLink?: string;
        };
        const fileName = meta.name || `resume-${fileId}.pdf`;
        const mimeType = meta.mimeType || "application/octet-stream";
        if (!isResumeFile(fileName, mimeType)) {
          throw new Error("Only PDF, DOC, or DOCX resume files are supported.");
        }
        const mediaRes = await fetchWithTimeout(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
            fileId
          )}?alt=media&key=${encodeURIComponent(config.apiKey)}`,
          undefined,
          45_000
        );
        if (mediaRes.ok) {
          const buffer = Buffer.from(await mediaRes.arrayBuffer());
          if (!buffer.length) throw new Error("Downloaded file is empty.");
          if (buffer.length > 8 * 1024 * 1024) {
            throw new Error("Resume must be under 8MB.");
          }
          return {
            buffer,
            fileName,
            mimeType,
            fileId,
            webViewLink: meta.webViewLink || driveViewUrl(fileId),
          };
        }
      }
    } catch (err) {
      if (err instanceof Error && /Only PDF|under 8MB|empty/.test(err.message)) {
        throw err;
      }
    }
  }

  // 3) Public "anyone with the link" uc download
  const publicResult = await downloadPublicDriveFile(fileId);
  if (publicResult) return publicResult;

  throw new Error(
    "Unable to access this Google Drive file. Make sure the link is valid and the file is shared (Anyone with the link), or connect Google Drive OAuth under Settings for private files."
  );
}

async function downloadPublicDriveFile(fileId: string): Promise<{
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  fileId: string;
  webViewLink: string;
} | null> {
  const url = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
  const res = await fetchWithTimeout(url, { redirect: "follow" }, 30_000);
  if (!res.ok) return null;

  const contentType = res.headers.get("content-type") || "";
  // Virus-scan interstitial for larger files
  if (contentType.includes("text/html")) {
    const html = await res.text();
    const confirm = html.match(/confirm=([0-9A-Za-z_]+)/);
    const confId = html.match(/name="id" value="([^"]+)"/);
    if (confirm) {
      const confirmUrl = `https://drive.google.com/uc?export=download&confirm=${confirm[1]}&id=${encodeURIComponent(
        confId?.[1] || fileId
      )}`;
      const res2 = await fetchWithTimeout(confirmUrl, { redirect: "follow" }, 45_000);
      if (!res2.ok) return null;
      const ct2 = res2.headers.get("content-type") || "";
      if (ct2.includes("text/html")) return null;
      const buffer = Buffer.from(await res2.arrayBuffer());
      if (!buffer.length || buffer.length > 8 * 1024 * 1024) return null;
      const disposition = res2.headers.get("content-disposition") || "";
      const nameMatch = disposition.match(/filename\*?=(?:UTF-8''|")?([^\";]+)/i);
      const fileName = decodeURIComponent(
        (nameMatch?.[1] || `resume-${fileId}.pdf`).replace(/"/g, "")
      );
      if (!isResumeFile(fileName, ct2)) return null;
      return {
        buffer,
        fileName,
        mimeType: ct2 || "application/octet-stream",
        fileId,
        webViewLink: driveViewUrl(fileId),
      };
    }
    return null;
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) return null;
  const disposition = res.headers.get("content-disposition") || "";
  const nameMatch = disposition.match(/filename\*?=(?:UTF-8''|")?([^\";]+)/i);
  const fileName = decodeURIComponent(
    (nameMatch?.[1] || `resume-${fileId}.pdf`).replace(/"/g, "")
  );
  if (!isResumeFile(fileName, contentType)) return null;
  return {
    buffer,
    fileName,
    mimeType: contentType || "application/octet-stream",
    fileId,
    webViewLink: driveViewUrl(fileId),
  };
}

export type DriveFolderFile = {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  modifiedTime?: string | null;
};

type DriveListedFile = {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  modifiedTime?: string | null;
  shortcutDetails?: { targetId?: string | null; targetMimeType?: string | null } | null;
};

type DriveListClient = {
  files: {
    list: (params: Record<string, unknown>) => Promise<{
      data: {
        nextPageToken?: string | null;
        files?: Array<{
          id?: string | null;
          name?: string | null;
          mimeType?: string | null;
          webViewLink?: string | null;
          modifiedTime?: string | null;
          shortcutDetails?: { targetId?: string | null; targetMimeType?: string | null } | null;
        }> | null;
      };
    }>;
    get: (params: Record<string, unknown>) => Promise<{
      data: {
        id?: string | null;
        name?: string | null;
        mimeType?: string | null;
        webViewLink?: string | null;
        modifiedTime?: string | null;
        shortcutDetails?: { targetId?: string | null; targetMimeType?: string | null } | null;
      };
    }>;
  };
};

/** Fetch with AbortSignal timeout so Drive calls cannot hang the sync worker. */
async function fetchWithTimeout(
  input: string,
  init: RequestInit | undefined,
  ms: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Google Drive request timed out after ${Math.round(ms / 1000)}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function driveListBlockedMessage(raw?: string): string {
  const msg = (raw || "").toLowerCase();
  if (
    msg.includes("are blocked") ||
    msg.includes("api drive method") ||
    msg.includes("requests to this api")
  ) {
    return (
      "Google Drive folder listing is blocked for your API key on this server. " +
      "This usually happens when the API key has HTTP referrer restrictions (browser-only). " +
      "Fix: open Settings → Google Drive Integration and click Connect Google Drive so sync uses OAuth. " +
      "Also set OAuth redirect URI to your live site callback " +
      "(e.g. https://hrms.ekrocx.org/api/integrations/google-drive/oauth/callback) in Google Cloud Console."
    );
  }
  return raw || "Drive API list failed";
}

async function getDriveListClient(): Promise<{ drive: DriveListClient; mode: "oauth" | "apiKey" }> {
  const config = await getGoogleDriveConfig();

  // Folder sync should use OAuth. API keys with referrer/IP restrictions often fail
  // on production hosts with: "DriveFiles.List are blocked".
  if (config.refreshToken || config.accessToken) {
    try {
      const { drive } = await getAuthedDrive();
      return { drive: drive as unknown as DriveListClient, mode: "oauth" };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "OAuth Drive client failed";
      // Fall through to API key only if OAuth credentials are broken
      if (!config.apiKey) throw err;
      console.warn("[google-drive] OAuth list client failed, trying API key:", msg);
    }
  }

  if (config.apiKey) {
    const apiKey = config.apiKey;
    const drive: DriveListClient = {
      files: {
        async list(params) {
          const sp = new URLSearchParams();
          for (const [k, v] of Object.entries(params)) {
            if (v === undefined || v === null || v === "") continue;
            sp.set(k, String(v));
          }
          sp.set("key", apiKey);
          const res = await fetchWithTimeout(
            `https://www.googleapis.com/drive/v3/files?${sp.toString()}`,
            undefined,
            30_000
          );
          const data = (await res.json()) as {
            error?: { message?: string };
            nextPageToken?: string;
            files?: DriveListedFile[];
          };
          if (!res.ok) {
            throw new Error(driveListBlockedMessage(data.error?.message));
          }
          return { data };
        },
        async get(params) {
          const fileId = String(params.fileId || "");
          const sp = new URLSearchParams();
          if (params.fields) sp.set("fields", String(params.fields));
          if (params.supportsAllDrives) sp.set("supportsAllDrives", "true");
          sp.set("key", apiKey);
          const res = await fetchWithTimeout(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${sp.toString()}`,
            undefined,
            20_000
          );
          const data = (await res.json()) as {
            error?: { message?: string };
          } & Partial<DriveListedFile>;
          if (!res.ok) {
            throw new Error(driveListBlockedMessage(data.error?.message));
          }
          return { data };
        },
      },
    };
    return { drive, mode: "apiKey" };
  }

  throw new Error(
    "Google Drive is not connected. Open Settings → Google Drive Integration, save your OAuth Client ID/Secret, then click Connect Google Drive. Folder sync requires OAuth on production (API keys alone are often blocked)."
  );
}

async function listChildrenInFolder(
  drive: DriveListClient,
  folderId: string
): Promise<DriveListedFile[]> {
  const q = `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`;
  const out: DriveListedFile[] = [];
  let pageToken: string | undefined;

  do {
    const res = await drive.files.list({
      q,
      fields:
        "nextPageToken, files(id, name, mimeType, webViewLink, modifiedTime, shortcutDetails(targetId, targetMimeType))",
      pageSize: 100,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    for (const f of res.data.files || []) {
      if (!f.id || !f.name) continue;
      out.push({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType || "application/octet-stream",
        webViewLink: f.webViewLink || driveViewUrl(f.id),
        modifiedTime: f.modifiedTime,
        shortcutDetails: f.shortcutDetails,
      });
    }
    pageToken = res.data.nextPageToken || undefined;
  } while (pageToken);

  return out;
}

/**
 * List resume files in the configured Drive folder (and one level of subfolders).
 * Supports OAuth (private folders) or API key (public/shared folders).
 */
export async function listResumeFilesInFolder(folderId?: string): Promise<DriveFolderFile[]> {
  const config = await getGoogleDriveConfig();
  const raw = (folderId || config.folderId || config.folderUrl || "").trim();
  const id = extractDriveId(raw) || "";
  if (!id) {
    throw new Error(
      "Google Drive folder is not configured. Paste a folder link under Settings → Google Drive Integration."
    );
  }

  // Persist corrected folder id when a full URL was previously stored
  if (config.folderId !== id || (config.folderUrl && !extractDriveId(config.folderId))) {
    await saveGoogleDriveConfig({ folderId: id, folderUrl: config.folderUrl || raw }).catch(
      () => undefined
    );
  }

  const { drive } = await getDriveListClient();
  const files: DriveFolderFile[] = [];
  const seen = new Set<string>();
  const folderQueue: Array<{ folderId: string; depth: number }> = [{ folderId: id, depth: 0 }];
  const maxDepth = 2;

  while (folderQueue.length) {
    const current = folderQueue.shift()!;
    const children = await listChildrenInFolder(drive, current.folderId);

    for (const child of children) {
      let fileId = child.id;
      let fileName = child.name;
      let mimeType = child.mimeType;
      let webViewLink = child.webViewLink;
      let modifiedTime = child.modifiedTime;

      // Resolve Drive shortcuts to their target file
      if (mimeType === "application/vnd.google-apps.shortcut") {
        const targetId = child.shortcutDetails?.targetId;
        if (!targetId) continue;
        try {
          const meta = await drive.files.get({
            fileId: targetId,
            fields: "id, name, mimeType, webViewLink, modifiedTime",
            supportsAllDrives: true,
          });
          if (!meta.data.id || !meta.data.name) continue;
          fileId = meta.data.id;
          fileName = meta.data.name;
          mimeType = meta.data.mimeType || "application/octet-stream";
          webViewLink = meta.data.webViewLink || driveViewUrl(fileId);
          modifiedTime = meta.data.modifiedTime;
        } catch {
          continue;
        }
      }

      if (mimeType === "application/vnd.google-apps.folder") {
        if (current.depth < maxDepth) {
          folderQueue.push({ folderId: fileId, depth: current.depth + 1 });
        }
        continue;
      }

      if (!isResumeFile(fileName, mimeType)) continue;
      if (seen.has(fileId)) continue;
      seen.add(fileId);
      files.push({
        id: fileId,
        name: fileName,
        mimeType,
        webViewLink,
        modifiedTime,
      });
    }
  }

  return files;
}
