/**
 * Daily birthday & work-anniversary notification generator.
 * Schedule with Windows Task Scheduler or cron:
 *   node scripts/run-celebrations.js
 */
const { PrismaClient } = require("@prisma/client");

// Re-implement a thin runner that hits the same DB rules via dynamic import of compiled TS is hard.
// Call the HTTP endpoint if server is up; otherwise inline minimal generation via prisma.

async function viaHttp() {
  const base = process.env.APP_URL || "http://localhost:3000";
  const secret = process.env.CRON_SECRET || "";
  const res = await fetch(`${base}/api/cron/celebrations?force=1`, {
    method: "POST",
    headers: secret ? { "x-cron-secret": secret } : {},
  });
  const json = await res.json();
  console.log(json);
  if (!res.ok) process.exit(1);
}

viaHttp().catch((e) => {
  console.error(e);
  process.exit(1);
});
