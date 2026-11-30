import { prisma } from "@/lib/prisma";
import { withAuth, jsonError } from "@/lib/api";
import { fullName, formatDate } from "@/lib/utils";

export async function GET(request: Request) {
  return withAuth(async () => {
    const { searchParams } = new URL(request.url);
    const format = (searchParams.get("format") || "csv").toLowerCase();
    const status = searchParams.get("status");
    const employeeId = searchParams.get("employeeId");

    const assets = await prisma.asset.findMany({
      where: {
        deletedAt: null,
        ...(status ? { status: status as never } : {}),
        ...(employeeId
          ? { currentAssignment: { employeeId: Number(employeeId) } }
          : {}),
      },
      include: {
        category: true,
        systemConfiguration: true,
        currentAssignment: {
          include: {
            employee: {
              select: { employeeCode: true, firstName: true, lastName: true },
            },
          },
        },
      },
      orderBy: { assetCode: "asc" },
    });

    // Never include credentials in exports
    const rows = assets.map((a) => ({
      assetCode: a.assetCode,
      name: a.name,
      category: a.category.name,
      brand: a.brand || "",
      model: a.model || "",
      serialNumber: a.serialNumber || "",
      status: a.status,
      condition: a.condition,
      assignedTo: a.currentAssignment
        ? `${a.currentAssignment.employee.employeeCode} - ${fullName(
            a.currentAssignment.employee.firstName,
            a.currentAssignment.employee.lastName
          )}`
        : "",
      assignedAt: a.currentAssignment ? formatDate(a.currentAssignment.assignedAt) : "",
      purchaseDate: formatDate(a.purchaseDate),
      warrantyExpiry: formatDate(a.warrantyExpiry),
      vendor: a.vendor || "",
      processor: a.systemConfiguration?.processor || "",
      ram: a.systemConfiguration?.ramCapacity || "",
      storage: [a.systemConfiguration?.storageType, a.systemConfiguration?.storageCapacity]
        .filter(Boolean)
        .join(" "),
      os: a.systemConfiguration?.operatingSystem || "",
    }));

    if (format === "json") {
      return new Response(JSON.stringify({ items: rows }, null, 2), {
        headers: {
          "Content-Type": "application/json",
          "Content-Disposition": 'attachment; filename="assets-export.json"',
        },
      });
    }

    if (format !== "csv" && format !== "excel") {
      return jsonError("Unsupported format. Use csv or json.", 400);
    }

    const headers = Object.keys(rows[0] || {
      assetCode: "",
      name: "",
      category: "",
      brand: "",
      model: "",
      serialNumber: "",
      status: "",
      condition: "",
      assignedTo: "",
      assignedAt: "",
      purchaseDate: "",
      warrantyExpiry: "",
      vendor: "",
      processor: "",
      ram: "",
      storage: "",
      os: "",
    });
    const csv = [
      headers.join(","),
      ...rows.map((r) =>
        headers
          .map((h) => `"${String((r as Record<string, string>)[h] ?? "").replace(/"/g, '""')}"`)
          .join(",")
      ),
    ].join("\n");

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv;charset=utf-8",
        "Content-Disposition": 'attachment; filename="assets-export.csv"',
      },
    });
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
