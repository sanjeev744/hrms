import type { SessionUser } from "./session-options";

export function isAdmin(user: SessionUser) {
  return user.role === "SUPER_ADMIN";
}

export function isHrOrAdmin(user: SessionUser) {
  return user.role === "SUPER_ADMIN" || user.role === "HR_MANAGER";
}

export function canManageEmployees(user: SessionUser) {
  return isHrOrAdmin(user);
}

export function canApproveLeaves(user: SessionUser) {
  return isHrOrAdmin(user);
}

export function canManageRecruitment(user: SessionUser) {
  return isHrOrAdmin(user);
}

export function canManagePayroll(user: SessionUser) {
  return isHrOrAdmin(user);
}

export function canApprovePayroll(user: SessionUser) {
  return isHrOrAdmin(user);
}

export function canViewPayslip(user: SessionUser, employeeId: number) {
  if (isHrOrAdmin(user)) return true;
  return user.employeeId === employeeId;
}

export function canAccessEmployeeRecord(
  user: SessionUser,
  employeeId: number,
  employeeUserId?: number
) {
  if (isHrOrAdmin(user)) return true;
  if (user.employeeId && user.employeeId === employeeId) return true;
  if (employeeUserId && user.id === employeeUserId) return true;
  return false;
}

export function canGenerateDocuments(user: SessionUser) {
  return isHrOrAdmin(user);
}

export function canManageDocumentTemplates(user: SessionUser) {
  return isHrOrAdmin(user);
}

export function canManageLetterhead(user: SessionUser) {
  return isAdmin(user);
}

export function canViewGeneratedDocument(
  user: SessionUser,
  employeeId: number,
  sharedWithEmployee: boolean
) {
  if (isHrOrAdmin(user)) return true;
  return user.employeeId === employeeId && sharedWithEmployee;
}

export function canManageAssets(user: SessionUser) {
  return isHrOrAdmin(user);
}

export function canManageAssetCredentials(user: SessionUser) {
  return isAdmin(user);
}
