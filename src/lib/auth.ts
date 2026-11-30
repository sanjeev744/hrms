import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import { getSession } from "./session";
import { createAuditLog } from "./audit";
import { accountAccessDeniedMessage, statusAllowsLogin } from "./employee-status";
import type { SessionUser } from "./session-options";

const MAX_LOGIN_ATTEMPTS = 5;
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

export function hashPassword(password: string) {
  return bcrypt.hash(password, 12);
}

export function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

function checkRateLimit(key: string) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) return false;
  entry.count += 1;
  return true;
}

function clearRateLimit(key: string) {
  loginAttempts.delete(key);
}

export async function loginUser(email: string, password: string, ip?: string) {
  const key = `${email.toLowerCase()}:${ip || "local"}`;
  if (!checkRateLimit(key)) {
    return { ok: false as const, error: "Too many login attempts. Try again in 15 minutes." };
  }

  const user = await prisma.user.findFirst({
    where: { email: email.toLowerCase(), deletedAt: null },
    include: {
      role: true,
      employee: true,
    },
  });

  if (!user || !user.isActive) {
    return { ok: false as const, error: "Invalid email or password." };
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    return { ok: false as const, error: "Invalid email or password." };
  }

  if (
    user.employee &&
    !user.employee.deletedAt &&
    !statusAllowsLogin(user.employee.employmentStatus)
  ) {
    return {
      ok: false as const,
      error: accountAccessDeniedMessage(user.employee.employmentStatus),
    };
  }

  clearRateLimit(key);

  const sessionUser: SessionUser = {
    id: user.id,
    email: user.email,
    role: user.role.name,
    employeeId: user.employee?.id ?? null,
    employeeCode: user.employee?.employeeCode ?? null,
    firstName: user.employee?.firstName ?? null,
    lastName: user.employee?.lastName ?? null,
    mustChangePassword: user.mustChangePassword,
  };

  const session = await getSession();
  session.user = sessionUser;
  session.isLoggedIn = true;
  await session.save();

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  await createAuditLog({
    userId: user.id,
    action: "LOGIN",
    entityType: "User",
    entityId: String(user.id),
    ipAddress: ip,
  });

  return { ok: true as const, user: sessionUser };
}

export async function logoutUser() {
  const session = await getSession();
  const userId = session.user?.id;
  session.destroy();
  if (userId) {
    await createAuditLog({
      userId,
      action: "LOGOUT",
      entityType: "User",
      entityId: String(userId),
    });
  }
}
