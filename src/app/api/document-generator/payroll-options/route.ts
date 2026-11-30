import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import { canGenerateDocuments } from "@/lib/permissions";

export async function GET(request: Request) {
  return withAuth(async ({ user }) => {
    if (!canGenerateDocuments(user)) return jsonError("Forbidden", 403);
    const employeeId = Number(new URL(request.url).searchParams.get("employeeId"));
    if (!employeeId) return jsonError("employeeId is required", 400);

    const items = await prisma.payroll.findMany({
      where: { employeeId },
      orderBy: [{ year: "desc" }, { month: "desc" }],
      take: 24,
      select: {
        id: true,
        year: true,
        month: true,
        netSalary: true,
        grossSalary: true,
        status: true,
        paymentStatus: true,
      },
    });

    return jsonOk(items);
  });
}
