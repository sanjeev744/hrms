import type { EmploymentStatus, Prisma } from "@prisma/client";

export const EMPLOYMENT_STATUSES = [
  "ACTIVE",
  "INACTIVE",
  "RESIGNED",
  "TERMINATED",
] as const satisfies readonly EmploymentStatus[];

export type EmploymentStatusValue = (typeof EMPLOYMENT_STATUSES)[number];

export const NON_ACTIVE_STATUSES: EmploymentStatusValue[] = [
  "INACTIVE",
  "RESIGNED",
  "TERMINATED",
];

export function isActiveEmploymentStatus(
  status?: string | null
): status is "ACTIVE" {
  return status === "ACTIVE";
}

/** Prisma filter for employees who may be included in active HR ops. */
export function activeEmployeeWhere(
  extra?: Prisma.EmployeeWhereInput
): Prisma.EmployeeWhereInput {
  return {
    deletedAt: null,
    employmentStatus: "ACTIVE",
    ...extra,
  };
}

export function statusAllowsLogin(status?: string | null): boolean {
  return isActiveEmploymentStatus(status);
}

export function accountAccessDeniedMessage(status?: string | null): string {
  const label = (status || "INACTIVE").replaceAll("_", " ").toLowerCase();
  return `Your employee account is ${label}. Contact HR if you need access restored.`;
}

/** Load employee and ensure ACTIVE for self-service / new operational actions. */
export async function assertEmployeeActiveForOps(
  employeeId: number,
  options?: { allowHistoricalCorrection?: boolean }
): Promise<{ ok: true } | { ok: false; message: string; status?: number }> {
  const { prisma } = await import("./prisma");
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { id: true, employmentStatus: true },
  });
  if (!employee) {
    return { ok: false, message: "Employee not found", status: 404 };
  }
  if (options?.allowHistoricalCorrection) {
    return { ok: true };
  }
  if (!isActiveEmploymentStatus(employee.employmentStatus)) {
    return {
      ok: false,
      message: `Employee is ${employee.employmentStatus.replaceAll("_", " ").toLowerCase()} and cannot be included in new attendance, leave, or payroll actions.`,
      status: 400,
    };
  }
  return { ok: true };
}
