import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE = process.env.APP_URL || "http://localhost:3000";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function extractCookies(res) {
  const fromGetSet = res.headers.getSetCookie?.() || [];
  if (fromGetSet.length) {
    return fromGetSet.map((c) => c.split(";")[0]).join("; ");
  }
  const raw = res.headers.get("set-cookie");
  if (!raw) return "";
  // Node may join multiple Set-Cookie with comma; keep name=value pairs only
  return raw
    .split(/,(?=\s*[^;=]+=)/)
    .map((p) => p.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
}

async function login() {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "admin@hrms.local",
      password: "ChangeMe@123",
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Login failed ${res.status}: ${JSON.stringify(body)}`);
  const cookie = extractCookies(res);
  if (!cookie) throw new Error("Login succeeded but no session cookie returned");
  return { cookie, body };
}

async function get(path, cookie) {
  const res = await fetch(`${BASE}${path}`, { headers: { Cookie: cookie } });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* binary */
  }
  return { res, text, json };
}

async function main() {
  const results = [];

  const sick = await prisma.leaveType.findUnique({ where: { code: "SK" } });
  const oldSl = await prisma.leaveType.findFirst({
    where: { code: "SL", name: { contains: "Sick" } },
  });
  assert(sick, "Sick Leave type SK missing");
  assert(!oldSl, "Sick Leave still using SL code");
  results.push("OK leave type SK");

  const orphan = await prisma.$queryRawUnsafe(`
    SELECT COUNT(*) AS c FROM attendance a
    WHERE a.status='ON_LEAVE'
      AND NOT EXISTS (
        SELECT 1 FROM leave_requests lr
        WHERE lr.employee_id=a.employee_id
          AND lr.status='APPROVED'
          AND lr.start_date<=a.date
          AND lr.end_date>=a.date
      )
  `);
  assert(Number(orphan[0].c) === 0, `orphan ON_LEAVE rows: ${orphan[0].c}`);
  results.push("OK no orphan ON_LEAVE");

  const terminated = await prisma.employee.findFirst({
    where: { employeeCode: "EMP-0003" },
  });
  assert(terminated?.employmentStatus === "TERMINATED", "EMP-0003 not terminated");
  assert(terminated?.lastWorkingDay, "EMP-0003 missing lastWorkingDay");
  results.push("OK terminated employee lastWorkingDay");

  const { cookie } = await login();
  results.push("OK login");

  const endpoints = [
    "/api/auth/me",
    "/api/employees?lite=1&pageSize=20&status=ACTIVE",
    "/api/departments",
    "/api/attendance?view=monthly&month=11&year=2026&pageSize=50&lite=1",
    "/api/attendance/summary?month=11&year=2026",
    "/api/leaves?pageSize=20",
    "/api/holidays",
    "/api/reports/monthly?month=11&year=2026&format=json",
    "/api/payroll?month=11&year=2026",
    "/api/candidates?pageSize=10",
    "/api/notifications?pageSize=10",
    "/api/settings",
    "/api/assets?pageSize=10",
  ];

  for (const path of endpoints) {
    const { res, json, text } = await get(path, cookie);
    if (!res.ok) {
      throw new Error(`FAIL ${path} -> ${res.status} ${text.slice(0, 300)}`);
    }
    results.push(`OK ${path}`);
    if (path.includes("reports/monthly") && Array.isArray(json?.rows)) {
      const inactive = json.rows.find((r) => String(r.employeeId) === "EMP-0003");
      assert(!inactive, "Reports still include terminated EMP-0003");
      results.push("OK reports exclude terminated");
    }
  }

  const exportRes = await fetch(`${BASE}/api/attendance/export?month=11&year=2026`, {
    headers: { Cookie: cookie },
  });
  const exportBuf = Buffer.from(await exportRes.arrayBuffer());
  if (!exportRes.ok) {
    throw new Error(`Export failed ${exportRes.status}: ${exportBuf.toString("utf8").slice(0, 300)}`);
  }
  const ctype = exportRes.headers.get("content-type") || "";
  assert(
    ctype.includes("spreadsheetml") || ctype.includes("octet-stream"),
    `Unexpected export content-type: ${ctype}`
  );
  assert(exportBuf.length > 1000, "Export file too small");
  results.push(`OK attendance matrix export (${exportBuf.length} bytes)`);

  console.log(results.join("\n"));
  console.log("\nALL SMOKE TESTS PASSED");
}

main()
  .catch((err) => {
    console.error("\nSMOKE TEST FAILED:", err.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
