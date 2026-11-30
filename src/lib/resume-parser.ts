import path from "path";
import mammoth from "mammoth";

export type ParsedResumeFields = {
  fullName: string | null;
  email: string | null;
  phone: string | null;
  skills: string | null;
  technologies: string[];
  totalExperience: number | null;
  education: string | null;
  currentCompany: string | null;
  currentDesignation: string | null;
  currentLocation: string | null;
  noticePeriodDays: number | null;
  currentSalary: number | null;
  expectedSalary: number | null;
};

export type TechnologyRef = { id: number; name: string };

/** Common technology aliases → canonical catalog name for matching. */
const TECH_ALIASES: Record<string, string[]> = {
  "React": ["react", "react.js", "reactjs", "react native"],
  "Angular": ["angular", "angularjs", "angular.js"],
  "Vue": ["vue", "vue.js", "vuejs"],
  "Node.js": ["node", "node.js", "nodejs", "express"],
  "Java": ["java", "spring", "spring boot", "j2ee"],
  "Python": ["python", "django", "flask", "fastapi"],
  "PHP": ["php", "laravel", "codeigniter"],
  ".NET": [".net", "dotnet", "c#", "asp.net", "csharp"],
  "Android": ["android", "kotlin"],
  "iOS": ["ios", "swift", "objective-c"],
  "Flutter": ["flutter", "dart"],
  "DevOps": ["devops", "docker", "kubernetes", "k8s", "jenkins", "ci/cd", "terraform"],
  "AWS": ["aws", "amazon web services", "ec2", "s3", "lambda"],
  "Azure": ["azure", "microsoft azure"],
  "SQL": ["sql", "mysql", "postgresql", "postgres", "mssql", "oracle"],
  "MongoDB": ["mongodb", "mongo"],
  "TypeScript": ["typescript", "ts"],
  "JavaScript": ["javascript", "js", "es6"],
  "QA": ["qa", "selenium", "cypress", "testing", "automation testing"],
  "UI/UX": ["ui/ux", "figma", "adobe xd", "ui design", "ux design"],
  "Shopify": ["shopify", "liquid"],
  "WordPress": ["wordpress", "wp"],
  "Next.js": ["next", "next.js", "nextjs"],
};

function normalizePhone(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("+91") && digits.length >= 12) return digits.slice(0, 13);
  if (digits.startsWith("91") && digits.length === 12) return `+${digits}`;
  const only = digits.replace(/\D/g, "");
  if (only.length === 10) return only;
  if (only.length === 11 && only.startsWith("0")) return only.slice(1);
  return only.slice(0, 15) || raw.trim();
}

function extractEmail(text: string): string | null {
  const m = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return m ? m[0].toLowerCase() : null;
}

function extractPhone(text: string): string | null {
  const patterns = [
    /(?:\+91[\s-]*)?[6-9]\d{9}\b/,
    /(?:\+?\d{1,3}[\s-]*)?\(?\d{2,4}\)?[\s.-]*\d{3,4}[\s.-]*\d{4}\b/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const phone = normalizePhone(m[0]);
      if (phone.replace(/\D/g, "").length >= 10) return phone;
    }
  }
  return null;
}

function extractName(text: string, email: string | null): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines.slice(0, 12)) {
    if (email && line.toLowerCase().includes(email.split("@")[0].toLowerCase()) && line.includes("@")) {
      continue;
    }
    if (/@|http|www\.|linkedin|github|curriculum|resume|cv\b/i.test(line)) continue;
    if (/^\+?\d/.test(line)) continue;
    if (line.length < 3 || line.length > 60) continue;
    // Prefer 2–4 capitalized words
    if (/^[A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+){1,3}$/.test(line)) {
      return line;
    }
  }

  // Fallback: email local-part
  if (email) {
    const local = email.split("@")[0].replace(/[._0-9]+/g, " ").trim();
    if (local.length >= 3) {
      return local
        .split(/\s+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(" ");
    }
  }
  return null;
}

function extractExperienceYears(text: string): number | null {
  const patterns = [
    /(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:total\s+)?experience/i,
    /(?:total\s+)?experience\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)/i,
    /(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\s+(?:in|as|of)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const n = Number(m[1]);
      if (n > 0 && n <= 50) return Math.round(n * 10) / 10;
    }
  }
  return null;
}

function sectionBlock(text: string, headers: string[]): string | null {
  const headerRe = new RegExp(
    `(?:^|\\n)\\s*(?:${headers.join("|")})\\s*[:\\-]?\\s*\\n([\\s\\S]{10,800}?)(?=\\n\\s*(?:EXPERIENCE|EDUCATION|SKILLS|PROJECTS|CERTIFICATION|SUMMARY|OBJECTIVE|WORK HISTORY|EMPLOYMENT)\\b|$)`,
    "i"
  );
  const m = text.match(headerRe);
  return m?.[1]?.trim() || null;
}

function extractEducation(text: string): string | null {
  const block = sectionBlock(text, [
    "EDUCATION",
    "ACADEMIC DETAILS",
    "QUALIFICATION",
    "ACADEMICS",
  ]);
  if (block) {
    return block
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(
        (l) =>
          Boolean(l) &&
          !/notice\s*period|current\s*(ctc|salary)|expected\s*(ctc|salary)/i.test(l)
      )
      .slice(0, 6)
      .join("\n")
      .slice(0, 1000) || null;
  }
  const degree = text.match(
    /\b((?:B\.?Tech|B\.?E\.?|M\.?Tech|M\.?E\.?|MCA|BCA|B\.?Sc|M\.?Sc|MBA|Diploma|Ph\.?D)[^.\n]{0,80})/i
  );
  return degree ? degree[1].trim() : null;
}

function extractLabeled(text: string, labels: string[]): string | null {
  for (const label of labels) {
    const re = new RegExp(
      `${label}\\s*[:\\-]\\s*([^\\n,]{2,120})`,
      "i"
    );
    const m = text.match(re);
    if (m?.[1]) {
      const val = m[1].trim().replace(/\s{2,}/g, " ");
      if (val && !/^n\/?a$/i.test(val)) return val.slice(0, 200);
    }
  }
  return null;
}

function extractSalary(text: string, labels: string[]): number | null {
  for (const label of labels) {
    const re = new RegExp(
      `${label}\\s*[:\\-]?\\s*(?:INR|Rs\\.?|₹)?\\s*([\\d,]+(?:\\.\\d+)?)\\s*(LPA|Lakh|Lakhs|CTC)?`,
      "i"
    );
    const m = text.match(re);
    if (!m) continue;
    let amount = Number(m[1].replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const unit = (m[2] || "").toLowerCase();
    if (unit.startsWith("l")) amount = amount * 100000; // LPA → annual approx
    if (amount > 1_000_000_000) continue;
    return Math.round(amount);
  }
  return null;
}

function extractNoticeDays(text: string): number | null {
  const m = text.match(
    /notice\s*period\s*[:\-]?\s*(\d+)\s*(days?|months?)/i
  );
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  return /month/i.test(m[2]) ? n * 30 : n;
}

function extractSkills(text: string): string | null {
  const block = sectionBlock(text, [
    "SKILLS",
    "TECHNICAL SKILLS",
    "KEY SKILLS",
    "CORE COMPETENCIES",
    "TECHNOLOGIES",
  ]);
  if (block) {
    return block
      .replace(/[•|]/g, ",")
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter((s) => s.length > 1 && s.length < 40)
      .slice(0, 40)
      .join(", ");
  }
  return null;
}

/**
 * Match resume text against technology catalog (+ aliases).
 * Primary = first / strongest match; others become secondary.
 */
export function categorizeTechnologies(
  text: string,
  catalog: TechnologyRef[]
): { primaryTechnologyId: number | null; technologyIds: number[]; matchedNames: string[] } {
  const lower = text.toLowerCase();
  const scored: { id: number; name: string; score: number }[] = [];

  for (const tech of catalog) {
    const name = tech.name.trim();
    if (!name) continue;
    const aliases =
      TECH_ALIASES[name] ||
      Object.entries(TECH_ALIASES).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ||
      [];
    const needles = [name.toLowerCase(), ...aliases.map((a) => a.toLowerCase())];
    let score = 0;
    for (const needle of needles) {
      if (!needle) continue;
      const re = new RegExp(`\\b${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
      const hits = lower.match(re);
      if (hits) score += hits.length * (needle === name.toLowerCase() ? 3 : 2);
    }
    if (score > 0) scored.push({ id: tech.id, name, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 6);
  return {
    primaryTechnologyId: top[0]?.id ?? null,
    technologyIds: top.map((t) => t.id),
    matchedNames: top.map((t) => t.name),
  };
}

export async function extractTextFromResume(
  buffer: Buffer,
  fileName: string
): Promise<{ text: string } | { error: string }> {
  const ext = path.extname(fileName).toLowerCase();

  if (ext === ".pdf") {
    try {
      const mod = await import("pdf-parse");
      const pdfParse = (mod.default || mod) as (
        data: Buffer
      ) => Promise<{ text: string; numpages?: number }>;
      const result = await pdfParse(buffer);
      const text = (result.text || "").replace(/\u0000/g, "").trim();
      if (!text || text.length < 30) {
        return {
          error:
            "Could not read text from this PDF. It may be scanned/image-only. Try a text PDF or DOCX.",
        };
      }
      return { text };
    } catch {
      return { error: "Failed to parse PDF resume. Please upload a valid text PDF or DOCX." };
    }
  }

  if (ext === ".docx") {
    try {
      const result = await mammoth.extractRawText({ buffer });
      const text = (result.value || "").trim();
      if (!text || text.length < 30) {
        return { error: "Could not extract readable text from this DOCX resume." };
      }
      return { text };
    } catch {
      return { error: "Failed to parse DOCX resume. Please try another file or PDF." };
    }
  }

  if (ext === ".doc") {
    return {
      error:
        "Legacy .DOC files are not supported for auto-fill. Please convert to PDF or DOCX and try again.",
    };
  }

  return {
    error: "Unsupported file type. Upload a PDF or DOCX resume.",
  };
}

export function parseResumeText(
  text: string,
  catalog: TechnologyRef[] = []
): ParsedResumeFields & {
  primaryTechnologyId: number | null;
  technologyIds: number[];
  matchedTechnologyNames: string[];
} {
  const email = extractEmail(text);
  const phone = extractPhone(text);
  const fullName = extractName(text, email);
  const totalExperience = extractExperienceYears(text);
  const education = extractEducation(text);
  const skills = extractSkills(text);
  const currentCompany = extractLabeled(text, [
    "Current Company",
    "Company",
    "Organization",
    "Employer",
    "Present Employer",
  ]);
  const currentDesignation = extractLabeled(text, [
    "Current Designation",
    "Designation",
    "Title",
    "Role",
    "Position",
    "Job Title",
  ]);
  const currentLocation = extractLabeled(text, [
    "Current Location",
    "Location",
    "Address",
    "City",
    "Based in",
  ]);
  const noticePeriodDays = extractNoticeDays(text);
  const currentSalary = extractSalary(text, [
    "Current Salary",
    "Current CTC",
    "Present CTC",
    "CTC",
  ]);
  const expectedSalary = extractSalary(text, [
    "Expected Salary",
    "Expected CTC",
    "Expected",
  ]);

  const categorized = categorizeTechnologies(
    `${text}\n${skills || ""}`,
    catalog
  );

  return {
    fullName,
    email,
    phone,
    skills,
    technologies: categorized.matchedNames,
    totalExperience,
    education,
    currentCompany,
    currentDesignation,
    currentLocation,
    noticePeriodDays,
    currentSalary,
    expectedSalary,
    primaryTechnologyId: categorized.primaryTechnologyId,
    technologyIds: categorized.technologyIds,
    matchedTechnologyNames: categorized.matchedNames,
  };
}
