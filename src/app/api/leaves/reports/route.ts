import { startOfMonth, endOfMonth, format } from "date-fns";
import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk, jsonError } from "@/lib/api";
import {
  getLeaveYearBounds,
  getLeaveYearKey,
  getLeaveYearStartYear,
} from "@/lib/leave-policy";
import { toDateOnly } from "@/lib/utils";

export async function GET(request: Request) {
  return withAuth(async () => {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "monthly";
    const year = parseInt(searchParams.get("year") || String(new Date().getFullYear()), 10);
    const month = parseInt(searchParams.get("month") || String(new Date().getMonth() + 1), 10);
    const leaveYearKey = searchParams.get("leaveYearKey") || getLeaveYearKey();

    if (type === "monthly") {
      const start = toDateOnly(startOfMonth(new Date(year, month - 1, 1)));
      const end = toDateOnly(endOfMonth(new Date(year, month - 1, 1)));

      const [leaves, shortLeaves, lateArrivals, wfh, sandwich] = await Promise.all([
        prisma.leaveRequest.findMany({
          where: {
            startDate: { lte: end },
            endDate: { gte: start },
          },
          include: {
            leaveType: true,
            employee: {
              select: {
                id: true,
                employeeCode: true,
                firstName: true,
                lastName: true,
                department: { select: { name: true } },
              },
            },
          },
          orderBy: { startDate: "asc" },
        }),
        prisma.shortLeaveRecord.findMany({
          where: { date: { gte: start, lte: end } },
          include: {
            employee: {
              select: { id: true, employeeCode: true, firstName: true, lastName: true },
            },
          },
        }),
        prisma.lateArrivalRecord.findMany({
          where: { date: { gte: start, lte: end } },
          include: {
            employee: {
              select: { id: true, employeeCode: true, firstName: true, lastName: true },
            },
          },
        }),
        prisma.workFromHomeRecord.findMany({
          where: { date: { gte: start, lte: end } },
          include: {
            employee: {
              select: { id: true, employeeCode: true, firstName: true, lastName: true },
            },
          },
        }),
        prisma.sandwichLeaveRecord.findMany({
          where: { createdAt: { gte: start, lte: end } },
          include: {
            leaveRequest: { include: { leaveType: true } },
            employee: {
              select: { id: true, employeeCode: true, firstName: true, lastName: true },
            },
          },
        }),
      ]);

      return jsonOk({
        type: "monthly",
        year,
        month,
        period: { from: format(start, "yyyy-MM-dd"), to: format(end, "yyyy-MM-dd") },
        summary: {
          leaveRequests: leaves.length,
          approvedLeaves: leaves.filter((l) => l.status === "APPROVED").length,
          shortLeaves: shortLeaves.length,
          lateArrivals: lateArrivals.length,
          wfh: wfh.length,
          sandwichFlags: sandwich.length,
        },
        leaves,
        shortLeaves,
        lateArrivals,
        wfh,
        sandwich,
      });
    }

    if (type === "annual") {
      const bounds = getLeaveYearBounds(leaveYearKey);
      const startYear = getLeaveYearStartYear(leaveYearKey);

      const [balances, leaves, allocations, shortLeaves, wfh] = await Promise.all([
        prisma.leaveBalance.findMany({
          where: { year: startYear },
          include: {
            leaveType: true,
            employee: {
              select: {
                id: true,
                employeeCode: true,
                firstName: true,
                lastName: true,
                department: { select: { name: true } },
              },
            },
          },
        }),
        prisma.leaveRequest.findMany({
          where: {
            startDate: { gte: bounds.start, lte: bounds.end },
          },
          include: {
            leaveType: true,
            employee: {
              select: { id: true, employeeCode: true, firstName: true, lastName: true },
            },
          },
        }),
        prisma.leaveAllocation.findMany({
          where: { leaveYearKey },
          include: {
            leaveType: true,
            employee: {
              select: { id: true, employeeCode: true, firstName: true, lastName: true },
            },
          },
        }),
        prisma.shortLeaveRecord.findMany({
          where: { date: { gte: bounds.start, lte: bounds.end } },
        }),
        prisma.workFromHomeRecord.findMany({
          where: {
            date: { gte: bounds.start, lte: bounds.end },
            status: "APPROVED",
          },
        }),
      ]);

      return jsonOk({
        type: "annual",
        leaveYearKey,
        period: {
          from: format(bounds.start, "yyyy-MM-dd"),
          to: format(bounds.end, "yyyy-MM-dd"),
        },
        summary: {
          employeesWithBalance: new Set(balances.map((b) => b.employeeId)).size,
          leaveRequests: leaves.length,
          shortLeaves: shortLeaves.length,
          approvedWfhDays: wfh.length,
        },
        balances: balances.map((b) => ({
          ...b,
          available:
            Number(b.allocated) + Number(b.carriedForward) - Number(b.used) - Number(b.pending),
        })),
        allocations,
        leaves,
        shortLeaves,
        wfh,
      });
    }

    return jsonError("Invalid type. Use monthly or annual.", 400);
  }, ["SUPER_ADMIN", "HR_MANAGER"]);
}
