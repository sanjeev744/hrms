/**
 * Smoke-test signature/stamp upload + delete against local server.
 * Usage: node scripts/smoke-signature.js [baseUrl]
 */
const fs = require("fs");
const path = require("path");

const base = process.argv[2] || "http://localhost:3000";

function cookieHeader(res) {
  const raw = res.headers.getSetCookie?.() || [];
  if (raw.length) return raw.map((c) => c.split(";")[0]).join("; ");
  const single = res.headers.get("set-cookie");
  return single ? single.split(",")[0].split(";")[0] : "";
}

function assertFile(rel, shouldExist) {
  const upload = path.join(process.cwd(), "uploads", rel);
  const pub = path.join(process.cwd(), "public", rel);
  const up = fs.existsSync(upload);
  const pb = fs.existsSync(pub);
  console.log(`FILE ${rel}: upload=${up} public=${pb}`);
  if (shouldExist && (!up || !pb)) {
    throw new Error(`Expected ${rel} in uploads+public`);
  }
  if (!shouldExist && (up || pb)) {
    throw new Error(`Expected ${rel} deleted from uploads+public`);
  }
}

async function main() {
  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@hrms.local", password: "ChangeMe@123" }),
  });
  const loginJson = await loginRes.json();
  if (!loginRes.ok || loginJson.success === false) {
    throw new Error(`Login failed: ${loginRes.status} ${JSON.stringify(loginJson)}`);
  }
  const cookie = cookieHeader(loginRes);
  if (!cookie) throw new Error("No session cookie from login");

  const pngPath = path.join(process.cwd(), "public", "letterhead", "logo.png");
  const buf = fs.readFileSync(pngPath);

  // Upload signature + stamp together
  const fd = new FormData();
  fd.append("signatoryName", "Smoke Test Signatory");
  fd.append("signature", new Blob([buf], { type: "image/png" }), "sig-test.png");
  fd.append("stamp", new Blob([buf], { type: "image/png" }), "stamp-test.png");

  const upRes = await fetch(`${base}/api/document-generator/signature`, {
    method: "POST",
    headers: { Cookie: cookie },
    body: fd,
  });
  const upJson = await upRes.json();
  console.log("UPLOAD", upRes.status, JSON.stringify(upJson.data, null, 2));
  if (!upRes.ok || !upJson?.data?.stampPath || !upJson?.data?.signaturePath) {
    throw new Error("Upload did not persist both paths");
  }
  assertFile("letterhead/digital-signature.png", true);
  assertFile("letterhead/company-stamp.png", true);

  const staticSig = await fetch(`${base}/letterhead/digital-signature.png`);
  const staticStamp = await fetch(`${base}/letterhead/company-stamp.png`);
  console.log("STATIC", staticSig.status, staticStamp.status);
  if (staticSig.status !== 200 || staticStamp.status !== 200) {
    throw new Error("Public static files not reachable");
  }

  // Clear stamp only
  const delStamp = await fetch(`${base}/api/document-generator/signature`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ clearStamp: true }),
  });
  const delStampJson = await delStamp.json();
  console.log("CLEAR STAMP", delStamp.status, JSON.stringify(delStampJson.data, null, 2));
  if (!delStamp.ok || delStampJson?.data?.stampPath || !delStampJson?.data?.signaturePath) {
    throw new Error("Stamp clear failed or wiped signature");
  }
  assertFile("letterhead/company-stamp.png", false);
  assertFile("letterhead/digital-signature.png", true);

  // Clear signature
  const delSig = await fetch(`${base}/api/document-generator/signature`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ clearSignature: true }),
  });
  const delSigJson = await delSig.json();
  console.log("CLEAR SIG", delSig.status, JSON.stringify(delSigJson.data, null, 2));
  if (!delSig.ok || delSigJson?.data?.signaturePath) {
    throw new Error("Signature clear failed");
  }
  assertFile("letterhead/digital-signature.png", false);

  // Re-upload both for the user to see in UI
  const fd2 = new FormData();
  fd2.append("signatoryName", "Authorized Signatory");
  fd2.append("signature", new Blob([buf], { type: "image/png" }), "sig-test.png");
  fd2.append("stamp", new Blob([buf], { type: "image/png" }), "stamp-test.png");
  const restore = await fetch(`${base}/api/document-generator/signature`, {
    method: "POST",
    headers: { Cookie: cookie },
    body: fd2,
  });
  const restoreJson = await restore.json();
  console.log("RESTORE", restore.status, restoreJson.data?.signaturePath, restoreJson.data?.stampPath);

  console.log("SMOKE OK");
}

main().catch((e) => {
  console.error("SMOKE FAIL", e);
  process.exit(1);
});
