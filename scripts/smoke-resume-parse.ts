import { parseResumeText } from "../src/lib/resume-parser";

const sample = `
RAHUL SHARMA
rahul.sharma@example.com
+91 9876543210

SKILLS
React, Next.js, TypeScript, Node.js, AWS

EXPERIENCE
5 years of experience
Current Company: Acme Technologies
Designation: Senior Software Engineer

EDUCATION
B.Tech Computer Science
Notice Period: 30 days
`;

const p = parseResumeText(sample, [
  { id: 1, name: "React" },
  { id: 2, name: "Node.js" },
  { id: 3, name: "AWS" },
  { id: 4, name: "Java" },
]);

console.log({
  email: p.email,
  phone: p.phone,
  name: p.fullName,
  exp: p.totalExperience,
  company: p.currentCompany,
  desig: p.currentDesignation,
  edu: p.education,
  primary: p.primaryTechnologyId,
  techs: p.matchedTechnologyNames,
  notice: p.noticePeriodDays,
});

if (!p.email || !p.phone || !p.primaryTechnologyId) {
  throw new Error("Expected email/phone/primary tech");
}
console.log("SMOKE OK");
