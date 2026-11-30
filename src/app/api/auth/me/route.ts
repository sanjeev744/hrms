import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { jsonError, jsonOk } from "@/lib/api";
import { statusAllowsLogin } from "@/lib/employee-status";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.user) {
    return jsonError("Unauthorized", 401);
  }

  const dbUser = await prisma.user.findFirst({
    where: { id: session.user.id, deletedAt: null },
    select: {
      id: true,
      isActive: true,
      employee: {
        select: {
          id: true,
          employmentStatus: true,
          deletedAt: true,
        },
      },
    },
  });

  if (
    !dbUser ||
    !dbUser.isActive ||
    (dbUser.employee &&
      !dbUser.employee.deletedAt &&
      !statusAllowsLogin(dbUser.employee.employmentStatus))
  ) {
    session.destroy();
    return jsonError("Unauthorized", 401);
  }

  const { searchParams } = new URL(request.url);
  const includeEmployee = searchParams.get("include") === "employee";

  if (!includeEmployee) {
    return jsonOk(session.user);
  }

  const employee = session.user.employeeId
    ? await prisma.employee.findUnique({
        where: { id: session.user.employeeId },
        include: {
          department: true,
          designation: true,
          reportingManager: {
            select: { id: true, firstName: true, lastName: true, employeeCode: true },
          },
        },
      })
    : null;

  return jsonOk({
    ...session.user,
    employee,
  });
}
