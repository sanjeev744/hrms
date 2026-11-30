import { prisma } from "./prisma";

export async function getEmployeeIdPrefix() {
  const setting = await prisma.companySetting.findUnique({
    where: { key: "employee_id_prefix" },
  });
  if (setting && typeof setting.value === "string") return setting.value;
  if (setting && setting.value && typeof setting.value === "object" && "value" in (setting.value as object)) {
    return String((setting.value as { value: string }).value);
  }
  return "EMP";
}

export async function generateEmployeeCode() {
  const prefix = await getEmployeeIdPrefix();
  const last = await prisma.employee.findFirst({
    where: { employeeCode: { startsWith: `${prefix}-` } },
    orderBy: { id: "desc" },
    select: { employeeCode: true },
  });

  let next = 1;
  if (last?.employeeCode) {
    const parts = last.employeeCode.split("-");
    const num = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(num)) next = num + 1;
  }

  return `${prefix}-${String(next).padStart(4, "0")}`;
}

export async function generateCandidateCode() {
  const last = await prisma.candidate.findFirst({
    orderBy: { id: "desc" },
    select: { candidateCode: true },
  });
  let next = 1;
  if (last?.candidateCode) {
    const num = parseInt(last.candidateCode.replace("CAND-", ""), 10);
    if (!Number.isNaN(num)) next = num + 1;
  }
  return `CAND-${String(next).padStart(4, "0")}`;
}
