const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();

async function main() {
  const row = await p.companySetting.findUnique({ where: { key: "google_drive_config" } });
  if (!row) {
    console.log("NO_CONFIG");
    return;
  }
  let c = row.value;
  if (c && typeof c === "object" && c.value) c = c.value;

  const folderId = String(c.folderId || "").trim();
  const apiKey = String(c.apiKey || "").trim();
  const clientId = String(c.clientId || "").trim();

  console.log(
    JSON.stringify(
      {
        enabled: c.enabled,
        folderId,
        folderUrl: c.folderUrl,
        redirectUri: c.redirectUri,
        connected: Boolean(c.refreshToken || c.accessToken),
        hasRefresh: Boolean(c.refreshToken),
        hasAccess: Boolean(c.accessToken),
        connectedEmail: c.connectedEmail || "",
        hasClientSecret: Boolean(c.clientSecret),
        clientIdPrefix: clientId.slice(0, 16),
        clientIdIsOAuth: /\.apps\.googleusercontent\.com$/i.test(clientId),
        clientIdIsApiKey: /^AIza/.test(clientId),
        apiKeyPrefix: apiKey.slice(0, 8),
        apiKeyLen: apiKey.length,
        apiKeyIsApiKey: /^AIza/.test(apiKey),
        lastSyncStatus: c.lastSyncStatus,
        lastSyncMessage: c.lastSyncMessage,
        lastSyncErrors: c.lastSyncErrors,
        tokenExpiry: c.tokenExpiry,
      },
      null,
      2
    )
  );

  if (apiKey && folderId) {
    const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=3&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url);
    const body = await res.json().catch(() => ({}));
    console.log("\nLIST:", res.status, JSON.stringify(body).slice(0, 500));
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => p.$disconnect());
