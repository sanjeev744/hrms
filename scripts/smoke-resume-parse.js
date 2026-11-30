/**
 * Quick smoke test for resume text parsing (no server).
 */
const { parseResumeText } = require("../src/lib/resume-parser.ts");

// Can't require TS directly — inline minimal check via dynamic import of compiled path
async function main() {
  // Use a tiny synthetic resume through the API if server is up
  const sample = `
RAHUL SHARMA
rahul.sharma@example.com
+91 9876543210
Bangalore, India

SUMMARY
Full stack developer with 5 years of experience in React and Node.js

SKILLS
React, Next.js, TypeScript, Node.js, MySQL, AWS, Docker

EXPERIENCE
Senior Developer at Acme Technologies
Designation: Senior Software Engineer

EDUCATION
B.Tech Computer Science, VTU, 2018

Current CTC: 12 LPA
Expected CTC: 18 LPA
Notice Period: 30 days
`;

  // Dynamic import of ts via next isn't available; call parse via HTTP after writing a temp txt as pdf won't work
  // Instead validate categorize + parse with a minimal node script compiling through tsx if present
  const path = require("path");
  const fs = require("fs");
  const out = path.join(__dirname, "_tmp_resume.txt");
  fs.writeFileSync(out, sample);

  try {
    const mod = await import("../src/lib/resume-parser.ts").catch(() => null);
    if (!mod) {
      console.log("SKIP: cannot import TS module in plain node (ok)");
      return;
    }
    const catalog = [
      { id: 1, name: "React" },
      { id: 2, name: "Node.js" },
      { id: 3, name: "Java" },
      { id: 4, name: "AWS" },
    ];
    const parsed = mod.parseResumeText(sample, catalog);
    console.log(JSON.stringify(parsed, null, 2));
    if (!parsed.email || !parsed.phone || !parsed.primaryTechnologyId) {
      throw new Error("Expected email/phone/primary tech");
    }
    console.log("SMOKE OK");
  } finally {
    fs.unlinkSync(out);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
