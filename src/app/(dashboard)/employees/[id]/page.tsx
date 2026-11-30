"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Download, FileText, Pencil, Trash2, Upload, UserCog } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { useSession } from "@/hooks/use-session";
import { unwrapEntity, unwrapList } from "@/lib/list-response";
import { formatDate, formatHours, fullName } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { PageLoader } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const EMPLOYEE_DOC_CATEGORIES = [
  "PAN Card",
  "Aadhaar Card",
  "Passport",
  "Driving License",
  "Educational Certificate",
  "Marksheet / Degree",
  "Experience Letter",
  "Previous Employment Documents",
  "Offer / Appointment Letter",
  "Relieving Letter",
  "Bank Details / Cancelled Cheque",
  "Address Proof",
  "Photo",
  "Other",
] as const;

type Tab = "details" | "attendance" | "leaves" | "documents" | "salary" | "assets";

type StatusHistoryRow = {
  id: number;
  fromStatus?: string | null;
  toStatus: string;
  deactivationDate?: string | null;
  lastWorkingDay?: string | null;
  reason?: string | null;
  remarks?: string | null;
  createdAt: string;
  changedBy?: {
    email?: string;
    employee?: { firstName?: string; lastName?: string } | null;
  } | null;
};

type Employee = {
  id: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
  email: string;
  personalEmail?: string | null;
  mobile?: string | null;
  joiningDate: string;
  dateOfBirth?: string | null;
  gender?: string | null;
  workLocation?: string | null;
  employmentType: string;
  employmentStatus: string;
  deactivationDate?: string | null;
  lastWorkingDay?: string | null;
  statusReason?: string | null;
  statusRemarks?: string | null;
  currentAddress?: string | null;
  department?: { name: string } | null;
  designation?: { name: string } | null;
  reportingManager?: { firstName: string; lastName: string } | null;
  user?: { isActive?: boolean } | null;
  statusHistory?: StatusHistoryRow[];
};

type AttendanceRow = {
  id: number;
  date: string;
  checkIn?: string | null;
  checkOut?: string | null;
  totalHours?: number | string | null;
  status: string;
};

type LeaveRow = {
  id: number | string;
  startDate: string;
  endDate: string;
  totalDays: number | string;
  status: string;
  leaveType?: { name: string };
  reason?: string;
  /** Synthetic row from attendance ABSENT (shown as Leave) */
  fromAbsence?: boolean;
};

type DocRow = {
  id: number;
  title: string;
  category: string;
  fileName: string;
  fileType?: string;
  fileSize?: number;
  version?: number;
  isSensitive?: boolean;
  employeeVisible?: boolean;
  createdAt: string;
};

type AssetRow = {
  id: number;
  assetCode: string;
  name: string;
  brand?: string | null;
  model?: string | null;
  status: string;
  category: { name: string };
  assignment?: {
    id: number;
    status: string;
    assignedAt: string;
    returnedAt?: string | null;
    conditionAtAssign: string;
  };
};

export default function EmployeeDetailPage() {
  const params = useParams();
  const id = String(params.id);
  const { user } = useSession();
  const canManageDocs = user?.role === "SUPER_ADMIN" || user?.role === "HR_MANAGER";
  const canManageStatus = user?.role === "SUPER_ADMIN" || user?.role === "HR_MANAGER";
  const [tab, setTab] = useState<Tab>("details");
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusForm, setStatusForm] = useState({
    employmentStatus: "ACTIVE",
    deactivationDate: new Date().toISOString().slice(0, 10),
    lastWorkingDay: "",
    reason: "",
    remarks: "",
  });
  const [attendance, setAttendance] = useState<AttendanceRow[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [documents, setDocuments] = useState<DocRow[]>([]);
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [salaries, setSalaries] = useState<any[]>([]);
  const [payrollHistory, setPayrollHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tabLoading, setTabLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outstandingAssets, setOutstandingAssets] = useState<AssetRow[]>([]);
  const [docMsg, setDocMsg] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docForm, setDocForm] = useState({
    category: "PAN Card",
    title: "",
    isSensitive: true,
    employeeVisible: true,
    file: null as File | null,
  });
  const canManageBank = user?.role === "SUPER_ADMIN" || user?.role === "HR_MANAGER";
  const [bankForm, setBankForm] = useState({
    paymentMethod: "BANK_TRANSFER",
    bankName: "",
    bankAccountNo: "",
    bankAccountNoConfirm: "",
    bankIfsc: "",
    bankAccountName: "",
    basicSalary: "",
    hra: "0",
    otherAllowances: "0",
    effectiveFrom: new Date().toISOString().slice(0, 10),
  });
  const [hasSalaryRecord, setHasSalaryRecord] = useState(false);
  const [bankSaving, setBankSaving] = useState(false);
  const [bankMsg, setBankMsg] = useState<string | null>(null);
  const [bankError, setBankError] = useState<string | null>(null);
  const [bankFieldErrors, setBankFieldErrors] = useState<Record<string, string>>({});

  const loadEmployee = useCallback(async () => {
    if (!id || id === "undefined") {
      setError("Invalid employee id");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJson<unknown>(`/api/employees/${id}`);
      const emp = unwrapEntity<Employee>(data, "employee");
      if (!emp?.id) throw new ApiError("Employee data missing", 404);
      setEmployee(emp);
    } catch (err) {
      setEmployee(null);
      setError(err instanceof ApiError ? err.message : "Failed to load employee");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadEmployee();
  }, [loadEmployee]);

  function openStatusModal() {
    if (!employee) return;
    setStatusError(null);
    setStatusForm({
      employmentStatus: employee.employmentStatus || "ACTIVE",
      deactivationDate:
        employee.deactivationDate?.slice(0, 10) || new Date().toISOString().slice(0, 10),
      lastWorkingDay: employee.lastWorkingDay?.slice(0, 10) || "",
      reason: employee.statusReason || "",
      remarks: employee.statusRemarks || "",
    });
    setStatusOpen(true);
  }

  async function saveStatus(e: FormEvent) {
    e.preventDefault();
    if (!employee) return;
    setStatusSaving(true);
    setStatusError(null);
    setStatusMsg(null);
    try {
      await fetchJson(`/api/employees/${id}/status`, {
        method: "PUT",
        body: JSON.stringify({
          employmentStatus: statusForm.employmentStatus,
          deactivationDate:
            statusForm.employmentStatus === "ACTIVE" ? null : statusForm.deactivationDate || null,
          lastWorkingDay: statusForm.lastWorkingDay || null,
          reason: statusForm.reason.trim() || null,
          remarks: statusForm.remarks.trim() || null,
        }),
      });
      setStatusOpen(false);
      setStatusMsg("Employee status updated. Login access synced.");
      await loadEmployee();
    } catch (err) {
      setStatusError(err instanceof ApiError ? err.message : "Failed to update status");
    } finally {
      setStatusSaving(false);
    }
  }

  useEffect(() => {
    if (!employee) return;
    if (!["INACTIVE", "RESIGNED", "TERMINATED"].includes(employee.employmentStatus)) {
      setOutstandingAssets([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchJson<unknown>(
          `/api/assets?employeeId=${id}&activeOnly=1`
        );
        if (!cancelled) setOutstandingAssets(unwrapList<AssetRow>(data));
      } catch {
        if (!cancelled) setOutstandingAssets([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [employee, id]);

  useEffect(() => {
    if (!employee) return;
    let cancelled = false;
    (async () => {
      if (tab === "details") return;
      setTabLoading(true);
      try {
        if (tab === "attendance") {
          const now = new Date();
          const data = await fetchJson<unknown>(
            `/api/attendance?employeeId=${id}&view=monthly&month=${now.getMonth() + 1}&year=${now.getFullYear()}&pageSize=100`
          );
          if (!cancelled) setAttendance(unwrapList<AttendanceRow>(data));
        } else if (tab === "leaves") {
          const now = new Date();
          const monthKeys: { month: number; year: number }[] = [];
          for (let i = 0; i < 12; i++) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            monthKeys.push({ month: d.getMonth() + 1, year: d.getFullYear() });
          }
          const [leaveData, ...absentMonths] = await Promise.all([
            fetchJson<unknown>(`/api/leaves?employeeId=${id}&pageSize=100`),
            ...monthKeys.map(({ month, year }) =>
              fetchJson<unknown>(
                `/api/attendance?employeeId=${id}&view=monthly&month=${month}&year=${year}&status=ABSENT&pageSize=100&lite=1`
              ).catch(() => ({ items: [] }))
            ),
          ]);
          if (cancelled) return;
          const leaveRows = unwrapList<LeaveRow>(leaveData);
          const coversDate = (iso: string) => {
            const day = iso.slice(0, 10);
            return leaveRows.some((l) => {
              if (!["APPROVED", "PENDING"].includes((l.status || "").toUpperCase())) return false;
              const start = String(l.startDate).slice(0, 10);
              const end = String(l.endDate).slice(0, 10);
              return day >= start && day <= end;
            });
          };
          const absentAsLeave: LeaveRow[] = [];
          const seen = new Set<string>();
          for (const monthData of absentMonths) {
            for (const row of unwrapList<AttendanceRow>(monthData)) {
              if ((row.status || "").toUpperCase() !== "ABSENT") continue;
              const day = String(row.date).slice(0, 10);
              if (!day || seen.has(day) || coversDate(day)) continue;
              seen.add(day);
              absentAsLeave.push({
                id: `absent-${row.id}`,
                startDate: row.date,
                endDate: row.date,
                totalDays: 1,
                status: "ON_LEAVE",
                leaveType: { name: "Leave" },
                reason: "Auto from attendance (absent)",
                fromAbsence: true,
              });
            }
          }
          absentAsLeave.sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));
          if (!cancelled) setLeaves([...leaveRows, ...absentAsLeave]);
        } else if (tab === "documents") {
          const data = await fetchJson<unknown>(`/api/employees/${id}/documents`);
          if (!cancelled) setDocuments(unwrapList<DocRow>(data));
        } else if (tab === "assets") {
          const data = await fetchJson<unknown>(`/api/assets?employeeId=${id}`);
          if (!cancelled) setAssets(unwrapList<AssetRow>(data));
        } else if (tab === "salary") {
          const [salaryData, history, bank] = await Promise.all([
            fetchJson<unknown>(`/api/salaries?employeeId=${id}`),
            fetchJson<unknown>(
              `/api/payroll/reports?type=history&employeeId=${id}`
            ).catch(() => ({ rows: [] })),
            fetchJson<{
              salaryId: number | null;
              paymentMethod?: string;
              bankName?: string | null;
              bankAccountNo?: string | null;
              bankIfsc?: string | null;
              bankAccountName?: string | null;
              basicSalary?: string | number | null;
              hra?: string | number | null;
              otherAllowances?: string | number | null;
            }>(`/api/employees/${id}/bank`).catch(() => ({ salaryId: null } as { salaryId: number | null; paymentMethod?: string; bankName?: string | null; bankAccountNo?: string | null; bankIfsc?: string | null; bankAccountName?: string | null; basicSalary?: string | number | null; hra?: string | number | null; otherAllowances?: string | number | null })),
          ]);
          if (!cancelled) {
            setSalaries(unwrapList(salaryData));
            setPayrollHistory(unwrapList(history));
            setHasSalaryRecord(Boolean(bank.salaryId));
            const accountNo = bank.bankAccountNo || "";
            setBankForm({
              paymentMethod: bank.paymentMethod || "BANK_TRANSFER",
              bankName: bank.bankName || "",
              bankAccountNo: accountNo,
              bankAccountNoConfirm: accountNo,
              bankIfsc: bank.bankIfsc || "",
              bankAccountName:
                bank.bankAccountName ||
                fullName(employee.firstName, employee.lastName) ||
                "",
              basicSalary: bank.basicSalary != null ? String(bank.basicSalary) : "",
              hra: bank.hra != null ? String(bank.hra) : "0",
              otherAllowances:
                bank.otherAllowances != null ? String(bank.otherAllowances) : "0",
              effectiveFrom: new Date().toISOString().slice(0, 10),
            });
            setBankFieldErrors({});
            setBankMsg(null);
            setBankError(null);
          }
        }
      } catch {
        if (!cancelled) {
          if (tab === "attendance") setAttendance([]);
          if (tab === "leaves") setLeaves([]);
          if (tab === "documents") setDocuments([]);
          if (tab === "assets") setAssets([]);
          if (tab === "salary") {
            setSalaries([]);
            setPayrollHistory([]);
          }
        }
      } finally {
        if (!cancelled) setTabLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, employee, id]);

  if (loading && !employee) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200" />
        <div className="h-4 w-96 animate-pulse rounded bg-slate-100" />
        <div className="flex gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-9 w-24 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    );
  }
  if (error || !employee) {
    return (
      <Alert variant="error" title="Employee not found">
        {error || "Unable to load this employee."}
        <div className="mt-3">
          <Link href="/employees">
            <Button size="sm" variant="secondary">
              Back to list
            </Button>
          </Link>
        </div>
      </Alert>
    );
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "details", label: "Details" },
    { key: "attendance", label: "Attendance" },
    { key: "leaves", label: "Leaves" },
    { key: "salary", label: "Salary" },
    { key: "documents", label: "Documents" },
    { key: "assets", label: "Assigned Assets" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Link href="/employees">
            <Button variant="secondary" size="icon" aria-label="Back">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              {fullName(employee.firstName, employee.lastName)}
            </h2>
            <p className="text-sm text-slate-500">
              {employee.employeeCode} · {employee.designation?.name || "—"} ·{" "}
              {employee.department?.name || "—"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={statusBadgeVariant(employee.employmentStatus)}>
            {formatStatusLabel(employee.employmentStatus)}
          </Badge>
          {employee.user?.isActive === false ? (
            <Badge variant="muted">Login disabled</Badge>
          ) : null}
          {canManageStatus ? (
            <>
              <Link href={`/employees/${id}/edit`}>
                <Button size="sm" variant="secondary">
                  <Pencil className="mr-1.5 h-4 w-4" />
                  Edit
                </Button>
              </Link>
              <Button size="sm" variant="secondary" onClick={openStatusModal}>
                <UserCog className="mr-1.5 h-4 w-4" />
                Change status
              </Button>
            </>
          ) : null}
          <Link href={`/assets?employeeId=${id}`}>
            <Button size="sm" variant="secondary">
              Manage assets
            </Button>
          </Link>
        </div>
      </div>

      {statusMsg ? <Alert variant="success">{statusMsg}</Alert> : null}
      {statusError && !statusOpen ? <Alert variant="error">{statusError}</Alert> : null}

      {outstandingAssets.length > 0 ? (
        <Alert variant="warning" title="Exit checklist — outstanding assets">
          This employee still has {outstandingAssets.length} assigned asset(s):{" "}
          {outstandingAssets.map((a) => a.assetCode).join(", ")}. Return or transfer them before
          completing exit.
          <div className="mt-2">
            <Button size="sm" variant="secondary" onClick={() => setTab("assets")}>
              Review Assigned Assets
            </Button>
          </div>
        </Alert>
      ) : null}

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              tab === t.key
                ? "bg-primary text-white"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "details" ? (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Personal</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <Row label="Work email" value={employee.email} />
                <Row label="Personal email" value={employee.personalEmail || "—"} />
                <Row label="Mobile" value={employee.mobile || "—"} />
                <Row label="Date of birth" value={formatDate(employee.dateOfBirth)} />
                <Row label="Gender" value={formatStatusLabel(employee.gender)} />
                <Row label="Designation" value={employee.designation?.name || "—"} />
                <Row label="Joining date" value={formatDate(employee.joiningDate)} />
                <Row label="Relieving date" value={formatDate(employee.lastWorkingDay)} />
                <Row label="Address" value={employee.currentAddress || "—"} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
                <CardTitle>Employment</CardTitle>
                {canManageStatus ? (
                  <Button size="sm" variant="secondary" onClick={openStatusModal}>
                    Change status
                  </Button>
                ) : null}
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <Row label="Joined" value={formatDate(employee.joiningDate)} />
                <Row label="Relieving date" value={formatDate(employee.lastWorkingDay)} />
                <Row label="Type" value={formatStatusLabel(employee.employmentType)} />
                <Row label="Status" value={formatStatusLabel(employee.employmentStatus)} />
                <Row label="Location" value={employee.workLocation || "—"} />
                <Row
                  label="Manager"
                  value={
                    employee.reportingManager
                      ? fullName(
                          employee.reportingManager.firstName,
                          employee.reportingManager.lastName
                        )
                      : "—"
                  }
                />
                {employee.employmentStatus !== "ACTIVE" ? (
                  <>
                    <Row label="Deactivation date" value={formatDate(employee.deactivationDate)} />
                    <Row label="Reason" value={employee.statusReason || "—"} />
                    <Row label="Remarks" value={employee.statusRemarks || "—"} />
                  </>
                ) : null}
              </CardContent>
            </Card>
          </div>

          {canManageStatus ? (
            <Card>
              <CardHeader>
                <CardTitle>Status change history</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {(employee.statusHistory || []).length === 0 ? (
                  <div className="p-5">
                    <EmptyState
                      title="No status changes yet"
                      description="Changes made by Admin or HR will appear here."
                    />
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>When</TableHead>
                        <TableHead>Change</TableHead>
                        <TableHead>Relieving date</TableHead>
                        <TableHead>Reason</TableHead>
                        <TableHead>Updated by</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(employee.statusHistory || []).map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="whitespace-nowrap text-sm">
                            {formatDate(row.createdAt, true)}
                          </TableCell>
                          <TableCell className="text-sm">
                            <span className="text-slate-500">
                              {row.fromStatus ? formatStatusLabel(row.fromStatus) : "—"}
                            </span>
                            {" → "}
                            <Badge variant={statusBadgeVariant(row.toStatus)}>
                              {formatStatusLabel(row.toStatus)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm">
                            {formatDate(row.lastWorkingDay)}
                          </TableCell>
                          <TableCell className="max-w-[220px] truncate text-sm">
                            {row.reason || "—"}
                          </TableCell>
                          <TableCell className="text-sm">
                            {row.changedBy?.employee
                              ? fullName(
                                  row.changedBy.employee.firstName || "",
                                  row.changedBy.employee.lastName || ""
                                )
                              : row.changedBy?.email || "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      <Modal
        open={statusOpen}
        onClose={() => !statusSaving && setStatusOpen(false)}
        title="Change employee status"
        description="Inactive, resigned, and terminated employees lose HRMS login immediately. Records are kept."
        footer={
          <>
            <Button
              variant="secondary"
              disabled={statusSaving}
              onClick={() => setStatusOpen(false)}
            >
              Cancel
            </Button>
            <Button form="employee-status-form" type="submit" loading={statusSaving}>
              Save status
            </Button>
          </>
        }
      >
        {statusError && statusOpen ? (
          <Alert variant="error" className="mb-3">
            {statusError}
          </Alert>
        ) : null}
        <form id="employee-status-form" onSubmit={saveStatus} className="space-y-3">
          <div>
            <Label htmlFor="emp-status">Status *</Label>
            <Select
              id="emp-status"
              required
              value={statusForm.employmentStatus}
              onChange={(e) =>
                setStatusForm((f) => ({ ...f, employmentStatus: e.target.value }))
              }
            >
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="RESIGNED">Resigned</option>
              <option value="TERMINATED">Terminated</option>
            </Select>
          </div>
          {statusForm.employmentStatus !== "ACTIVE" ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="deactivation-date">Deactivation date *</Label>
                  <Input
                    id="deactivation-date"
                    type="date"
                    required
                    value={statusForm.deactivationDate}
                    onChange={(e) =>
                      setStatusForm((f) => ({ ...f, deactivationDate: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="last-working-day">Relieving date</Label>
                  <Input
                    id="last-working-day"
                    type="date"
                    value={statusForm.lastWorkingDay}
                    onChange={(e) =>
                      setStatusForm((f) => ({ ...f, lastWorkingDay: e.target.value }))
                    }
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="status-reason">Reason *</Label>
                <Input
                  id="status-reason"
                  required
                  value={statusForm.reason}
                  onChange={(e) => setStatusForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="e.g. Resigned — joined another company"
                />
              </div>
            </>
          ) : (
            <div>
              <Label htmlFor="last-working-day-active">Relieving date (optional)</Label>
              <Input
                id="last-working-day-active"
                type="date"
                value={statusForm.lastWorkingDay}
                onChange={(e) =>
                  setStatusForm((f) => ({ ...f, lastWorkingDay: e.target.value }))
                }
              />
              <p className="mt-1 text-xs text-slate-500">
                Reactivating restores login access immediately.
              </p>
            </div>
          )}
          <div>
            <Label htmlFor="status-remarks">Remarks</Label>
            <Textarea
              id="status-remarks"
              rows={3}
              value={statusForm.remarks}
              onChange={(e) => setStatusForm((f) => ({ ...f, remarks: e.target.value }))}
              placeholder="Internal notes for HR"
            />
          </div>
        </form>
      </Modal>

      {tab !== "details" && tabLoading ? <PageLoader /> : null}

      {tab === "attendance" && !tabLoading ? (
        <Card>
          <CardContent className="p-0">
            {attendance.length === 0 ? (
              <div className="p-5">
                <EmptyState title="No attendance records" />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Check in</TableHead>
                    <TableHead>Check out</TableHead>
                    <TableHead>Hours</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {attendance.map((row) => {
                    const isAbsent = (row.status || "").toUpperCase() === "ABSENT";
                    const displayStatus = isAbsent ? "ON_LEAVE" : row.status;
                    return (
                    <TableRow key={row.id}>
                      <TableCell>{formatDate(row.date)}</TableCell>
                      <TableCell>{row.checkIn ? formatDate(row.checkIn, true) : "—"}</TableCell>
                      <TableCell>{row.checkOut ? formatDate(row.checkOut, true) : "—"}</TableCell>
                      <TableCell>{formatHours(row.totalHours)}</TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(displayStatus)}>
                          {isAbsent ? "Leave" : formatStatusLabel(row.status)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "leaves" && !tabLoading ? (
        <Card>
          <CardContent className="p-0">
            {leaves.length === 0 ? (
              <div className="p-5">
                <EmptyState title="No leave requests" />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Type</TableHead>
                    <TableHead>From</TableHead>
                    <TableHead>To</TableHead>
                    <TableHead>Days</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leaves.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        {row.fromAbsence ? "Leave" : row.leaveType?.name || "—"}
                        {row.fromAbsence ? (
                          <span className="ml-1 text-xs text-slate-400">(absent)</span>
                        ) : null}
                      </TableCell>
                      <TableCell>{formatDate(row.startDate)}</TableCell>
                      <TableCell>{formatDate(row.endDate)}</TableCell>
                      <TableCell>{row.totalDays}</TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(row.fromAbsence ? "ON_LEAVE" : row.status)}>
                          {row.fromAbsence ? "Leave" : formatStatusLabel(row.status)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "documents" && !tabLoading ? (
        <div className="space-y-4">
          {canManageDocs ? (
            <Card>
              <CardHeader>
                <CardTitle>Upload employee document</CardTitle>
                <p className="text-sm text-slate-500">
                  PAN, Aadhaar, education certificates, experience letters, and other KYC files.
                  Re-uploading the same category replaces the previous file (versioned).
                </p>
              </CardHeader>
              <CardContent>
                <form
                  className="space-y-3"
                  onSubmit={async (e: FormEvent) => {
                    e.preventDefault();
                    if (!docForm.file) {
                      setDocError("Please choose a file to upload.");
                      return;
                    }
                    setUploadingDoc(true);
                    setDocError(null);
                    setDocMsg(null);
                    try {
                      const form = new FormData();
                      form.append("file", docForm.file);
                      form.append("category", docForm.category);
                      form.append(
                        "title",
                        docForm.title.trim() || `${docForm.category} - ${employee.employeeCode}`
                      );
                      form.append("isSensitive", String(docForm.isSensitive));
                      form.append("employeeVisible", String(docForm.employeeVisible));
                      await fetchJson(`/api/employees/${id}/documents`, {
                        method: "POST",
                        body: form,
                      });
                      setDocMsg("Document uploaded successfully.");
                      setDocForm((prev) => ({ ...prev, title: "", file: null }));
                      const data = await fetchJson<unknown>(`/api/employees/${id}/documents`);
                      setDocuments(unwrapList<DocRow>(data));
                    } catch (err) {
                      setDocError(err instanceof ApiError ? err.message : "Upload failed");
                    } finally {
                      setUploadingDoc(false);
                    }
                  }}
                >
                  {docError ? <Alert variant="error">{docError}</Alert> : null}
                  {docMsg ? <Alert variant="success">{docMsg}</Alert> : null}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>Document type</Label>
                      <Select
                        required
                        value={docForm.category}
                        onChange={(e) =>
                          setDocForm((prev) => ({
                            ...prev,
                            category: e.target.value,
                            isSensitive: [
                              "PAN Card",
                              "Aadhaar Card",
                              "Passport",
                              "Bank Details / Cancelled Cheque",
                            ].includes(e.target.value),
                          }))
                        }
                      >
                        {EMPLOYEE_DOC_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label>Title (optional)</Label>
                      <Input
                        placeholder="e.g. PAN Card - front"
                        value={docForm.title}
                        onChange={(e) => setDocForm((prev) => ({ ...prev, title: e.target.value }))}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Label>File (PDF, JPG, PNG, DOC, DOCX)</Label>
                      <Input
                        type="file"
                        required
                        accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,application/pdf,image/*"
                        onChange={(e) =>
                          setDocForm((prev) => ({
                            ...prev,
                            file: e.target.files?.[0] || null,
                          }))
                        }
                      />
                      {docForm.file ? (
                        <p className="mt-1 text-xs text-slate-500">
                          Selected: {docForm.file.name} (
                          {(docForm.file.size / 1024).toFixed(1)} KB)
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 text-sm">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={docForm.isSensitive}
                        onChange={(e) =>
                          setDocForm((prev) => ({ ...prev, isSensitive: e.target.checked }))
                        }
                      />
                      Mark as sensitive (KYC / ID)
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={docForm.employeeVisible}
                        onChange={(e) =>
                          setDocForm((prev) => ({
                            ...prev,
                            employeeVisible: e.target.checked,
                          }))
                        }
                      />
                      Visible to employee in My Documents
                    </label>
                  </div>
                  <Button type="submit" loading={uploadingDoc}>
                    <Upload className="h-4 w-4" />
                    Upload document
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Uploaded documents</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {documents.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    icon={FileText}
                    title="No documents uploaded"
                    description={
                      canManageDocs
                        ? "Upload PAN, Aadhaar, education, or experience documents using the form above."
                        : "Documents shared with you will appear here."
                    }
                  />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Title</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>File</TableHead>
                      <TableHead>Uploaded</TableHead>
                      <TableHead></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {documents.map((doc) => (
                      <TableRow key={doc.id}>
                        <TableCell className="font-medium">
                          <div className="flex flex-wrap items-center gap-2">
                            {doc.title}
                            {doc.isSensitive ? (
                              <Badge variant="warning">Sensitive</Badge>
                            ) : null}
                            {doc.version && doc.version > 1 ? (
                              <Badge variant="muted">v{doc.version}</Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>{doc.category}</TableCell>
                        <TableCell className="max-w-[180px] truncate text-sm text-slate-600">
                          {doc.fileName}
                        </TableCell>
                        <TableCell>{formatDate(doc.createdAt, true)}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          <a
                            href={`/api/employees/${id}/documents/${doc.id}/download`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <Button size="sm" variant="ghost">
                              <Download className="h-4 w-4" />
                              Download
                            </Button>
                          </a>
                          {canManageDocs ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-rose-600"
                              onClick={async () => {
                                if (!confirm(`Delete "${doc.title}"?`)) return;
                                try {
                                  await fetchJson(
                                    `/api/employees/${id}/documents?docId=${doc.id}`,
                                    { method: "DELETE" }
                                  );
                                  setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
                                  setDocMsg("Document deleted.");
                                } catch (err) {
                                  setDocError(
                                    err instanceof ApiError ? err.message : "Delete failed"
                                  );
                                }
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "assets" && !tabLoading ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Assigned assets</CardTitle>
            <Link href="/assets">
              <Button size="sm" variant="secondary">
                Open IT Assets
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {assets.length === 0 ? (
              <div className="p-5">
                <EmptyState title="No assets assigned" description="Assign equipment from the IT Assets module." />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Asset ID</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Assigned</TableHead>
                    <TableHead>Assignment</TableHead>
                    <TableHead>Asset status</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {assets.map((row) => (
                    <TableRow key={`${row.id}-${row.assignment?.id || 0}`}>
                      <TableCell className="font-medium">{row.assetCode}</TableCell>
                      <TableCell>
                        <div>{row.name}</div>
                        <div className="text-xs text-slate-500">
                          {[row.brand, row.model].filter(Boolean).join(" / ") || "—"}
                        </div>
                      </TableCell>
                      <TableCell>{row.category.name}</TableCell>
                      <TableCell>
                        {row.assignment?.assignedAt
                          ? formatDate(row.assignment.assignedAt)
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(row.assignment?.status || "ACTIVE")}>
                          {formatStatusLabel(row.assignment?.status || "ACTIVE")}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(row.status)}>
                          {formatStatusLabel(row.status)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Link href={`/assets/${row.id}`}>
                          <Button size="sm" variant="ghost">
                            View
                          </Button>
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "salary" && !tabLoading ? (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Employee bank details</CardTitle>
              <p className="text-sm font-normal text-muted-foreground">
                Salary payment account used for payroll and salary slips
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {bankError ? <Alert variant="error">{bankError}</Alert> : null}
              {bankMsg ? <Alert>{bankMsg}</Alert> : null}

              {canManageBank ? (
                <form
                  className="space-y-6"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const errors: Record<string, string> = {};
                    const isBank = bankForm.paymentMethod === "BANK_TRANSFER";
                    if (isBank) {
                      if (!bankForm.bankAccountName.trim()) {
                        errors.bankAccountName = "Account holder name is required";
                      }
                      if (!bankForm.bankName.trim()) {
                        errors.bankName = "Bank name is required";
                      }
                      if (!bankForm.bankAccountNo.trim()) {
                        errors.bankAccountNo = "Account number is required";
                      } else if (!/^\d{9,18}$/.test(bankForm.bankAccountNo.trim())) {
                        errors.bankAccountNo = "Enter 9–18 digit account number";
                      }
                      if (bankForm.bankAccountNo !== bankForm.bankAccountNoConfirm) {
                        errors.bankAccountNoConfirm = "Account numbers do not match";
                      }
                      const ifsc = bankForm.bankIfsc.trim().toUpperCase();
                      if (!ifsc) {
                        errors.bankIfsc = "IFSC code is required";
                      } else if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
                        errors.bankIfsc = "Invalid IFSC (e.g. HDFC0001234)";
                      }
                    }
                    if (!hasSalaryRecord) {
                      if (!bankForm.basicSalary || Number(bankForm.basicSalary) <= 0) {
                        errors.basicSalary = "Basic salary is required";
                      }
                    }
                    setBankFieldErrors(errors);
                    if (Object.keys(errors).length) {
                      setBankError("Please fix the highlighted fields");
                      return;
                    }

                    void (async () => {
                      setBankSaving(true);
                      setBankError(null);
                      setBankMsg(null);
                      try {
                        const payload: Record<string, unknown> = {
                          paymentMethod: bankForm.paymentMethod,
                          bankName: bankForm.bankName.trim() || null,
                          bankAccountNo: bankForm.bankAccountNo.trim() || null,
                          bankIfsc: bankForm.bankIfsc.trim().toUpperCase() || null,
                          bankAccountName: bankForm.bankAccountName.trim() || null,
                        };
                        if (!hasSalaryRecord) {
                          payload.basicSalary = Number(bankForm.basicSalary);
                          payload.hra = Number(bankForm.hra || 0);
                          payload.otherAllowances = Number(bankForm.otherAllowances || 0);
                          payload.effectiveFrom = bankForm.effectiveFrom;
                        }
                        const saved = await fetchJson<{
                          salaryId: number;
                          bankName?: string | null;
                          bankAccountNo?: string | null;
                          bankIfsc?: string | null;
                          bankAccountName?: string | null;
                          paymentMethod?: string;
                        }>(`/api/employees/${id}/bank`, {
                          method: "PUT",
                          body: JSON.stringify(payload),
                        });
                        setHasSalaryRecord(true);
                        setBankForm((f) => ({
                          ...f,
                          paymentMethod: saved.paymentMethod || f.paymentMethod,
                          bankName: saved.bankName || "",
                          bankAccountNo: saved.bankAccountNo || "",
                          bankAccountNoConfirm: saved.bankAccountNo || "",
                          bankIfsc: saved.bankIfsc || "",
                          bankAccountName: saved.bankAccountName || "",
                        }));
                        setBankFieldErrors({});
                        setBankMsg("Bank details saved successfully");
                        const salaryData = await fetchJson<unknown>(
                          `/api/salaries?employeeId=${id}`
                        );
                        setSalaries(unwrapList(salaryData));
                      } catch (err) {
                        setBankError(
                          err instanceof ApiError ? err.message : "Failed to save bank details"
                        );
                      } finally {
                        setBankSaving(false);
                      }
                    })();
                  }}
                >
                  {!hasSalaryRecord ? (
                    <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-800">
                          Initial salary setup
                        </h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          This employee has no salary record yet. Enter salary amounts with bank
                          details to create both.
                        </p>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="space-y-2">
                          <Label htmlFor="bank-basic">Basic salary (₹) *</Label>
                          <Input
                            id="bank-basic"
                            type="number"
                            min="1"
                            step="0.01"
                            required
                            value={bankForm.basicSalary}
                            onChange={(e) =>
                              setBankForm((f) => ({ ...f, basicSalary: e.target.value }))
                            }
                          />
                          {bankFieldErrors.basicSalary ? (
                            <p className="text-xs text-rose-600">{bankFieldErrors.basicSalary}</p>
                          ) : null}
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="bank-hra">HRA (₹)</Label>
                          <Input
                            id="bank-hra"
                            type="number"
                            min="0"
                            step="0.01"
                            value={bankForm.hra}
                            onChange={(e) => setBankForm((f) => ({ ...f, hra: e.target.value }))}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="bank-allow">Other allowances (₹)</Label>
                          <Input
                            id="bank-allow"
                            type="number"
                            min="0"
                            step="0.01"
                            value={bankForm.otherAllowances}
                            onChange={(e) =>
                              setBankForm((f) => ({ ...f, otherAllowances: e.target.value }))
                            }
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="bank-effective">Effective from</Label>
                          <Input
                            id="bank-effective"
                            type="date"
                            value={bankForm.effectiveFrom}
                            onChange={(e) =>
                              setBankForm((f) => ({ ...f, effectiveFrom: e.target.value }))
                            }
                          />
                        </div>
                      </div>
                      <p className="text-xs text-slate-600">
                        Gross preview: ₹
                        {(
                          Number(bankForm.basicSalary || 0) +
                          Number(bankForm.hra || 0) +
                          Number(bankForm.otherAllowances || 0)
                        ).toLocaleString("en-IN", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                  ) : null}

                  <div className="space-y-4">
                    <h3 className="text-sm font-semibold text-slate-800">Payment &amp; account</h3>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="bank-method">Payment method *</Label>
                        <Select
                          id="bank-method"
                          value={bankForm.paymentMethod}
                          onChange={(e) =>
                            setBankForm((f) => ({ ...f, paymentMethod: e.target.value }))
                          }
                        >
                          <option value="BANK_TRANSFER">Bank Transfer</option>
                          <option value="CHEQUE">Cheque</option>
                          <option value="CASH">Cash</option>
                          <option value="UPI">UPI</option>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="bank-holder">Account holder name *</Label>
                        <Input
                          id="bank-holder"
                          value={bankForm.bankAccountName}
                          onChange={(e) =>
                            setBankForm((f) => ({ ...f, bankAccountName: e.target.value }))
                          }
                          placeholder="Name as per bank passbook"
                          required={bankForm.paymentMethod === "BANK_TRANSFER"}
                        />
                        {bankFieldErrors.bankAccountName ? (
                          <p className="text-xs text-rose-600">
                            {bankFieldErrors.bankAccountName}
                          </p>
                        ) : null}
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="bank-name">Bank name *</Label>
                        <Input
                          id="bank-name"
                          value={bankForm.bankName}
                          onChange={(e) =>
                            setBankForm((f) => ({ ...f, bankName: e.target.value }))
                          }
                          placeholder="e.g. HDFC Bank, SBI, ICICI"
                          required={bankForm.paymentMethod === "BANK_TRANSFER"}
                        />
                        {bankFieldErrors.bankName ? (
                          <p className="text-xs text-rose-600">{bankFieldErrors.bankName}</p>
                        ) : null}
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="bank-ifsc">IFSC code *</Label>
                        <Input
                          id="bank-ifsc"
                          value={bankForm.bankIfsc}
                          onChange={(e) =>
                            setBankForm((f) => ({
                              ...f,
                              bankIfsc: e.target.value.toUpperCase().replace(/\s/g, ""),
                            }))
                          }
                          placeholder="e.g. HDFC0001234"
                          maxLength={11}
                          required={bankForm.paymentMethod === "BANK_TRANSFER"}
                        />
                        {bankFieldErrors.bankIfsc ? (
                          <p className="text-xs text-rose-600">{bankFieldErrors.bankIfsc}</p>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            11 characters · 4 letters + 0 + 6 alphanumeric
                          </p>
                        )}
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="bank-acct">Account number *</Label>
                        <Input
                          id="bank-acct"
                          inputMode="numeric"
                          value={bankForm.bankAccountNo}
                          onChange={(e) =>
                            setBankForm((f) => ({
                              ...f,
                              bankAccountNo: e.target.value.replace(/\D/g, ""),
                            }))
                          }
                          placeholder="Enter account number"
                          autoComplete="off"
                          required={bankForm.paymentMethod === "BANK_TRANSFER"}
                        />
                        {bankFieldErrors.bankAccountNo ? (
                          <p className="text-xs text-rose-600">{bankFieldErrors.bankAccountNo}</p>
                        ) : null}
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="bank-acct-confirm">Confirm account number *</Label>
                        <Input
                          id="bank-acct-confirm"
                          inputMode="numeric"
                          value={bankForm.bankAccountNoConfirm}
                          onChange={(e) =>
                            setBankForm((f) => ({
                              ...f,
                              bankAccountNoConfirm: e.target.value.replace(/\D/g, ""),
                            }))
                          }
                          placeholder="Re-enter account number"
                          autoComplete="off"
                          required={bankForm.paymentMethod === "BANK_TRANSFER"}
                        />
                        {bankFieldErrors.bankAccountNoConfirm ? (
                          <p className="text-xs text-rose-600">
                            {bankFieldErrors.bankAccountNoConfirm}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
                    <Button type="submit" loading={bankSaving}>
                      Save bank details
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      Details are used for payroll bank transfer and payslips.
                    </p>
                  </div>
                </form>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Row
                    label="Payment method"
                    value={formatStatusLabel(bankForm.paymentMethod || "BANK_TRANSFER")}
                  />
                  <Row label="Account holder" value={bankForm.bankAccountName || "—"} />
                  <Row label="Bank name" value={bankForm.bankName || "—"} />
                  <Row label="IFSC" value={bankForm.bankIfsc || "—"} />
                  <Row label="Account number" value={bankForm.bankAccountNo || "—"} />
                  {!bankForm.bankName && !bankForm.bankAccountNo ? (
                    <p className="text-sm text-muted-foreground sm:col-span-2">
                      No bank details added yet.
                    </p>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Salary configuration</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {salaries.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    title="No salary configured"
                    description="Use the bank details form above to add salary + bank together, or open the Salaries module."
                    action={
                      <Link href="/salaries">
                        <Button size="sm" variant="secondary">
                          Open Salaries
                        </Button>
                      </Link>
                    }
                  />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Effective</TableHead>
                      <TableHead>Basic</TableHead>
                      <TableHead>HRA</TableHead>
                      <TableHead>Allowances</TableHead>
                      <TableHead>Gross</TableHead>
                      <TableHead>Bank</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {salaries.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>{formatDate(s.effectiveFrom)}</TableCell>
                        <TableCell>₹{Number(s.basicSalary).toLocaleString("en-IN")}</TableCell>
                        <TableCell>₹{Number(s.hra).toLocaleString("en-IN")}</TableCell>
                        <TableCell>
                          ₹{Number(s.otherAllowances).toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="font-medium">
                          ₹{Number(s.grossSalary).toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="text-sm text-slate-600">
                          {s.bankName || s.bankIfsc
                            ? [s.bankName, s.bankIfsc].filter(Boolean).join(" · ")
                            : "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusBadgeVariant(s.status)}>
                            {formatStatusLabel(s.status)}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Payroll history</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {payrollHistory.length === 0 ? (
                <div className="p-5">
                  <EmptyState title="No payroll records yet" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Period</TableHead>
                      <TableHead>Gross</TableHead>
                      <TableHead>Deductions</TableHead>
                      <TableHead>Net</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {payrollHistory.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>
                          {p.month}/{p.year}
                        </TableCell>
                        <TableCell>₹{Number(p.grossSalary).toLocaleString("en-IN")}</TableCell>
                        <TableCell>
                          ₹{Number(p.totalDeductions).toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="font-medium">
                          ₹{Number(p.netSalary).toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusBadgeVariant(p.status)}>
                            {formatStatusLabel(p.status)}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 last:border-0 last:pb-0">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-medium text-slate-800">{value}</span>
    </div>
  );
}
