import { getIronSession } from "iron-session";
import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { statusAllowsLogin } from "./employee-status";
import { sessionOptions, SessionData, SessionUser } from "./session-options";

export type { SessionData, SessionUser };
export { sessionOptions };

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions);
}

/**
 * Validates the session cookie and re-checks DB access so deactivated
 * employees lose HRMS access immediately (even with an existing cookie).
 */
export async function requireSession() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.user) {
    throw new Error("UNAUTHORIZED");
  }

  const dbUser = await prisma.user.findFirst({
    where: { id: session.user.id, deletedAt: null },
    select: {
      id: true,
      isActive: true,
      employee: {
        select: { employmentStatus: true, deletedAt: true },
      },
    },
  });

  if (!dbUser || !dbUser.isActive) {
    session.destroy();
    throw new Error("UNAUTHORIZED");
  }

  const emp = dbUser.employee;
  if (emp && !emp.deletedAt && !statusAllowsLogin(emp.employmentStatus)) {
    session.destroy();
    throw new Error("UNAUTHORIZED");
  }

  return session;
}

export async function requireRole(roles: Array<SessionUser["role"]>) {
  const session = await requireSession();
  if (!roles.includes(session.user!.role)) {
    throw new Error("FORBIDDEN");
  }
  return session;
}
