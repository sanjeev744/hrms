import { prisma } from "@/lib/prisma";
import { withAuth, jsonOk } from "@/lib/api";
import { toDateOnly } from "@/lib/utils";
import { startOfMonth, endOfMonth, addDays } from "date-fns";

export async function GET() {
  return withAuth(async ({ user }) => {
    const today = toDateOnly(new Date());
    const monthStart = startOfMonth(new Date());
    const monthEnd = endOfMonth(new Date());
    const in30Days = addDays(today, 30);

    if (user.role === "EMPLOYEE") {
      const employeeId = user.employeeId;
      if (!employeeId) return jsonOk({ role: user.role });

      const [
        employee,
        todayAttendance,
        leaveBalances,
        leaveHistory,
        holidays,
        announcements,
        pendingLeaves,
        myAssignedAssets,
      ] = await Promise.all([
        prisma.employee.findUnique({
          where: { id: employeeId },
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            email: true,
            joiningDate: true,
            employmentStatus: true,
            department: { select: { id: true, name: true } },
            designation: { select: { id: true, name: true } },
          },
        }),
        prisma.attendance.findUnique({
          where: { employeeId_date: { employeeId, date: today } },
        }),
        prisma.leaveBalance.findMany({
          where: { employeeId, year: today.getUTCFullYear() },
          include: { leaveType: { select: { id: true, name: true, code: true, isPaid: true } } },
        }),
        prisma.leaveRequest.findMany({
          where: { employeeId },
          select: {
            id: true,
            startDate: true,
            endDate: true,
            totalDays: true,
            status: true,
            createdAt: true,
            leaveType: { select: { id: true, name: true, code: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 5,
        }),
        prisma.holiday.findMany({
          where: { date: { gte: today, lte: in30Days } },
          select: { id: true, name: true, date: true, isOptional: true },
          orderBy: { date: "asc" },
        }),
        prisma.companyAnnouncement.findMany({
          where: { isActive: true },
          select: { id: true, title: true, content: true, publishedAt: true },
          orderBy: { publishedAt: "desc" },
          take: 5,
        }),
        prisma.leaveRequest.count({
          where: { employeeId, status: "PENDING" },
        }),
        prisma.assetAssignment.count({
          where: { employeeId, status: "ACTIVE" },
        }),
      ]);

      return jsonOk({
        role: user.role,
        employee,
        todayAttendance,
        leaveBalances,
        leaveHistory,
        holidays,
        announcements,
        pendingLeaves,
        myAssignedAssets,
        myAttendanceStatus: todayAttendance?.status || "ABSENT",
        checkedIn: !!todayAttendance?.checkIn,
        checkedOut: !!todayAttendance?.checkOut,
        todayCheckIn: todayAttendance?.checkIn?.toISOString() || null,
        todayCheckOut: todayAttendance?.checkOut?.toISOString() || null,
      });
    }

    const payrollYear = today.getUTCFullYear();
    const payrollMonth = today.getUTCMonth() + 1;

    const [
      totalEmployees,
      activeEmployees,
      inactiveEmployees,
      totalDepartments,
      todayPresent,
      todayAbsent,
      onLeaveToday,
      pendingLeaves,
      totalCandidates,
      openCandidates,
      resumesThisMonth,
      upcomingHolidays,
      recentActivities,
      recentEmployees,
      recentCandidates,
      upcomingInterviews,
      announcements,
      draftPayrolls,
      pendingSalaryPayments,
      totalAssets,
      assignedAssets,
    ] = await Promise.all([
      prisma.employee.count({ where: { deletedAt: null } }),
      prisma.employee.count({ where: { deletedAt: null, employmentStatus: "ACTIVE" } }),
      prisma.employee.count({
        where: { deletedAt: null, employmentStatus: { in: ["INACTIVE", "RESIGNED", "TERMINATED"] } },
      }),
      prisma.department.count({ where: { deletedAt: null, isActive: true } }),
      prisma.attendance.count({
        where: { date: today, status: { in: ["PRESENT", "LATE", "HALF_DAY"] } },
      }),
      prisma.attendance.count({ where: { date: today, status: "ABSENT" } }),
      prisma.attendance.count({ where: { date: today, status: "ON_LEAVE" } }),
      prisma.leaveRequest.count({ where: { status: "PENDING" } }),
      prisma.candidate.count({ where: { deletedAt: null } }),
      prisma.candidate.count({
        where: {
          deletedAt: null,
          status: { notIn: ["HIRED", "REJECTED"] },
        },
      }),
      prisma.candidate.count({
        where: {
          deletedAt: null,
          applicationDate: { gte: monthStart, lte: monthEnd },
        },
      }),
      prisma.holiday.findMany({
        where: { date: { gte: today, lte: in30Days } },
        select: { id: true, name: true, date: true, isOptional: true },
        orderBy: { date: "asc" },
        take: 5,
      }),
      prisma.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          createdAt: true,
          user: { select: { email: true } },
        },
      }),
      prisma.employee.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          email: true,
          createdAt: true,
          employmentStatus: true,
          department: { select: { id: true, name: true } },
          designation: { select: { id: true, name: true } },
        },
      }),
      prisma.candidate.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          candidateCode: true,
          fullName: true,
          email: true,
          status: true,
          createdAt: true,
        },
      }),
      prisma.interview.findMany({
        where: {
          scheduledAt: { gte: new Date() },
          status: "SCHEDULED",
        },
        select: {
          id: true,
          scheduledAt: true,
          mode: true,
          status: true,
          candidate: { select: { id: true, fullName: true, candidateCode: true } },
        },
        orderBy: { scheduledAt: "asc" },
        take: 5,
      }),
      prisma.companyAnnouncement.findMany({
        where: { isActive: true },
        select: { id: true, title: true, content: true, publishedAt: true },
        orderBy: { publishedAt: "desc" },
        take: 5,
      }),
      prisma.payroll.count({
        where: {
          year: payrollYear,
          month: payrollMonth,
          status: { in: ["DRAFT", "REVIEWED"] },
        },
      }),
      prisma.payroll.count({
        where: {
          year: payrollYear,
          month: payrollMonth,
          paymentStatus: { in: ["PENDING", "ON_HOLD"] },
        },
      }),
      prisma.asset.count({ where: { deletedAt: null } }),
      prisma.asset.count({ where: { deletedAt: null, status: "ASSIGNED" } }),
    ]);

    return jsonOk({
      role: user.role,
      totalEmployees,
      activeEmployees,
      inactiveEmployees,
      totalDepartments,
      presentToday: todayPresent,
      todayPresent,
      todayAbsent,
      onLeaveToday,
      pendingLeaves,
      totalCandidates,
      openCandidates,
      resumesThisMonth,
      totalAssets,
      assignedAssets,
      upcomingHolidays,
      recentActivities,
      recentEmployees,
      recentCandidates,
      upcomingInterviews,
      announcements,
      draftPayrolls,
      pendingSalaryPayments,
    });
  });
}
