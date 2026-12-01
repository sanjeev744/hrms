"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { CalendarDays, FileSpreadsheet, Plus } from "lucide-react";
import { fetchBlob, fetchJson, peekCachedJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { useSession } from "@/hooks/use-session";
import { dateInputValue, formatDate, formatHoursHHMM, fullName, toDateKey } from "@/lib/utils";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const WorkTracker = dynamic(
  () => import("@/components/activity/work-tracker").then((m) => m.WorkTracker),
  { ssr: false, loading: () => null }
);

type AttendanceRow = {
  id: number;
  date: string;
  checkIn?: string | null;
  checkOut?: string | null;
  totalHours?: number | string | null;
  status: string;
  employee?: { id: number; firstName: string; lastName: string; employeeCode: string };
};

type EmployeeOption = {
  id: number;
  firstName: string;
  lastName: string;
  employeeCode: string;
  departmentId?: number | null;
};

type DepartmentOption = { id: number; name: string };

export default function AttendancePage() {
  const { user } = useSession();
  const isHr = user?.role === "SUPER_ADMIN" || user?.role === "HR_MANAGER";
  const today = dateInputValue(new Date());
  const monthStart = dateInputValue(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const now = new Date();

  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [employeeId, setEmployeeId] = useState("");
  const [status, setStatus] = useState("");
  const [items, setItems] = useState<AttendanceRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportMonth, setExportMonth] = useState(String(now.getMonth() + 1));
  const [exportYear, setExportYear] = useState(String(now.getFullYear()));
  const [exportDepartmentId, setExportDepartmentId] = useState("");
  const [exportEmployeeId, setExportEmployeeId] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [employeeListOpen, setEmployeeListOpen] = useState(false);
  const employeePickerRef = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState({
    employeeIds: [] as number[],
    date: today,
    status: "PRESENT",
    checkIn: "09:00",
    checkOut: "18:00",
    notes: "",
  });

  const filteredEmployees = useMemo(() => {
    const q = employeeSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((emp) => {
      const name = fullName(emp.firstName, emp.lastName).toLowerCase();
      return (
        name.includes(q) ||
        emp.employeeCode.toLowerCase().includes(q) ||
        String(emp.id).includes(q)
      );
    });
  }, [employees, employeeSearch]);

  const selectedEmployees = useMemo(
    () => employees.filter((emp) => form.employeeIds.includes(emp.id)),
    [employees, form.employeeIds]
  );

  const load = useCallback(async () => {
    // Derive month/year from the YYYY-MM-DD filter strings (not Date UTC parsing).
    const fromKey = from || toDateKey(new Date());
    const toKey = to || fromKey;
    const [fromYear, fromMonth] = fromKey.split("-").map(Number);
    const [toYear, toMonth] = toKey.split("-").map(Number);

    // Include every month in the selected From–To range (not only endpoints).
    const monthsToFetch: Array<{ year: number; month: number }> = [];
    let y = fromYear;
    let m = fromMonth;
    while (y < toYear || (y === toYear && m <= toMonth)) {
      monthsToFetch.push({ year: y, month: m });
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
      // Safety: avoid runaway loops on bad input
      if (monthsToFetch.length > 36) break;
    }

    const buildUrl = (year: number, month: number, page = 1) => {
      const params = new URLSearchParams({
        view: "monthly",
        month: String(month),
        year: String(year),
        page: String(page),
        pageSize: "5000",
        lite: "1",
      });
      if (employeeId) params.set("employeeId", employeeId);
      if (status) params.set("status", status);
      return `/api/attendance?${params}`;
    };

    type AttPayload = {
      items?: AttendanceRow[];
      attendance?: AttendanceRow[];
      pagination?: { page: number; pageSize: number; total: number; totalPages: number };
    };

    async function fetchMonthAll(year: number, month: number) {
      const firstUrl = buildUrl(year, month, 1);
      const first = await fetchJson<AttPayload>(firstUrl, { cacheTtlMs: LIST_CACHE_TTL_MS });
      const rows = [...(first.items || first.attendance || [])];
      const totalPages = first.pagination?.totalPages || 1;
      if (totalPages > 1) {
        for (let page = 2; page <= totalPages; page++) {
          const next = await fetchJson<AttPayload>(buildUrl(year, month, page), {
            cacheTtlMs: LIST_CACHE_TTL_MS,
          });
          rows.push(...(next.items || next.attendance || []));
        }
      }
      return rows;
    }

    const applyList = (rows: AttendanceRow[]) => {
      const seen = new Set<number>();
      const list = rows.filter((row) => {
        if (seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
      });
      const filtered = list
        .filter((row) => {
          const key = toDateKey(row.date);
          return key >= fromKey && key <= toKey;
        })
        .sort((a, b) => {
          const da = toDateKey(a.date);
          const db = toDateKey(b.date);
          if (da !== db) return da > db ? -1 : 1;
          const ca = a.employee?.employeeCode || "";
          const cb = b.employee?.employeeCode || "";
          return ca.localeCompare(cb);
        });
      setItems(filtered);
    };

    const peeked = monthsToFetch.flatMap(({ year, month }) => {
      const cached = peekCachedJson<AttPayload>(buildUrl(year, month, 1));
      return cached ? cached.items || cached.attendance || [] : [];
    });
    if (peeked.length) {
      applyList(peeked);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const lists = await Promise.all(
        monthsToFetch.map(({ year, month }) => fetchMonthAll(year, month))
      );
      applyList(lists.flat());
    } catch (err) {
      if (!peeked.length) {
        setError(err instanceof ApiError ? err.message : "Failed to load attendance");
      }
    } finally {
      setLoading(false);
    }
  }, [from, to, employeeId, status]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!isHr) return;
    (async () => {
      try {
        const [empData, deptData] = await Promise.all([
          fetchJson<{ items?: EmployeeOption[]; employees?: EmployeeOption[] }>(
            "/api/employees?lite=1&pageSize=200&status=ACTIVE",
            { cacheTtlMs: REF_CACHE_TTL_MS }
          ),
          fetchJson<DepartmentOption[] | { items?: DepartmentOption[] }>("/api/departments", {
            cacheTtlMs: REF_CACHE_TTL_MS,
          }),
        ]);
        setEmployees(empData.items || empData.employees || []);
        setDepartments(Array.isArray(deptData) ? deptData : deptData.items || []);
      } catch {
        /* optional */
      }
    })();
  }, [isHr]);

  const exportEmployees = useMemo(() => {
    if (!exportDepartmentId) return employees;
    const deptId = Number(exportDepartmentId);
    return employees.filter((emp) => emp.departmentId === deptId);
  }, [employees, exportDepartmentId]);

  const exportYears = useMemo(() => {
    const currentYear = new Date().getFullYear();
    return Array.from({ length: 6 }, (_, i) => String(currentYear - i));
  }, []);

  function openExportModal() {
    setExportError(null);
    setExportMonth(String(now.getMonth() + 1));
    setExportYear(String(now.getFullYear()));
    setExportDepartmentId("");
    setExportEmployeeId(employeeId || "");
    setExportOpen(true);
  }

  async function exportMonthlyReport() {
    setExporting(true);
    setExportError(null);
    try {
      const params = new URLSearchParams({
        month: exportMonth,
        year: exportYear,
      });
      if (exportDepartmentId) params.set("departmentId", exportDepartmentId);
      if (exportEmployeeId) params.set("employeeId", exportEmployeeId);
      const blob = await fetchBlob(`/api/attendance/export?${params}`);
      downloadBlob(
        blob,
        `attendance-matrix-${exportYear}-${exportMonth.padStart(2, "0")}.xlsx`
      );
      setExportOpen(false);
    } catch (err) {
      setExportError(err instanceof ApiError ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  }

  const summary = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const row of items) counts[row.status] = (counts[row.status] || 0) + 1;
    return counts;
  }, [items]);

  function toggleEmployee(id: number) {
    setForm((f) => ({
      ...f,
      employeeIds: f.employeeIds.includes(id)
        ? f.employeeIds.filter((x) => x !== id)
        : [...f.employeeIds, id],
    }));
  }

  function selectAllFiltered() {
    setForm((f) => {
      const ids = new Set(f.employeeIds);
      for (const emp of filteredEmployees) ids.add(emp.id);
      return { ...f, employeeIds: Array.from(ids) };
    });
  }

  function clearSelectedEmployees() {
    setForm((f) => ({ ...f, employeeIds: [] }));
  }

  function openMarkModal() {
    setFormError(null);
    setEmployeeSearch("");
    setEmployeeListOpen(false);
    setForm({
      employeeIds: employeeId ? [Number(employeeId)] : [],
      date: today,
      status: "PRESENT",
      checkIn: "09:00",
      checkOut: "18:00",
      notes: "",
    });
    setModalOpen(true);
  }

  useEffect(() => {
    if (!employeeListOpen) return;
    function onPointerDown(e: MouseEvent) {
      const el = employeePickerRef.current;
      if (el && !el.contains(e.target as Node)) {
        setEmployeeListOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [employeeListOpen]);

  async function submitManual(e: FormEvent) {
    e.preventDefault();
    if (!form.employeeIds.length) {
      setFormError("Select at least one employee.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const result = await fetchJson<{
        successCount?: number;
        errorCount?: number;
        errors?: Array<{ employeeId: number; error: string }>;
      }>("/api/attendance", {
        method: "POST",
        body: JSON.stringify({
          employeeIds: form.employeeIds,
          date: form.date,
          status: form.status,
          checkIn: form.checkIn ? `${form.date}T${form.checkIn}:00+05:30` : null,
          checkOut: form.checkOut ? `${form.date}T${form.checkOut}:00+05:30` : null,
          notes: form.notes || null,
          reason: form.notes || "Manual attendance entry",
        }),
      });
      setModalOpen(false);
      await load();
      if (result.errorCount) {
        setError(
          `Marked ${result.successCount || 0} employee(s); ${result.errorCount} failed.`
        );
      }
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Attendance</h2>
          <p className="text-sm text-slate-500">Review daily attendance and manual adjustments.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/work-diary">
            <Button variant="secondary">My Work Diary</Button>
          </Link>
          {isHr ? (
            <>
              <Link href="/activity-monitoring">
                <Button variant="secondary">Activity Monitoring</Button>
              </Link>
              <Button variant="secondary" onClick={openExportModal}>
                <FileSpreadsheet className="h-4 w-4" />
                Export to Excel
              </Button>
              <Button onClick={openMarkModal}>
                <Plus className="h-4 w-4" />
                Mark attendance
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {user?.employeeId ? <WorkTracker onSessionChange={() => void load()} /> : null}

      <Card>
        <CardHeader className="flex-col items-stretch gap-3 lg:flex-row lg:items-end">
          <CardTitle className="sr-only">Filters</CardTitle>
          <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label>From</Label>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div>
              <Label>To</Label>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
            {isHr ? (
              <div>
                <Label>Employee</Label>
                <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                  <option value="">All employees</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employeeCode} — {fullName(emp.firstName, emp.lastName)}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
            <div>
              <Label>Status</Label>
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All</option>
                {[
                  "PRESENT",
                  "ABSENT",
                  "HALF_DAY",
                  "LATE",
                  "ON_LEAVE",
                  "SHORT_LEAVE",
                  "WORK_FROM_HOME",
                  "HOLIDAY",
                  "WEEKLY_OFF",
                ].map((s) => (
                  <option key={s} value={s}>
                    {formatStatusLabel(s)}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <Button variant="secondary" onClick={() => void load()}>
            Apply
          </Button>
        </CardHeader>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="muted">{items.length} record{items.length === 1 ? "" : "s"}</Badge>
        {Object.entries(summary).map(([key, count]) => (
          <Badge key={key} variant={statusBadgeVariant(key)}>
            {formatStatusLabel(key)}: {count}
          </Badge>
        ))}
      </div>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <PageLoader />
          ) : error ? (
            <div className="p-5">
              <Alert variant="error">{error}</Alert>
            </div>
          ) : items.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={CalendarDays}
                title="No attendance records"
                description="Adjust the date range or mark attendance manually."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  {isHr ? <TableHead>Employee</TableHead> : null}
                  <TableHead>Check in</TableHead>
                  <TableHead>Check out</TableHead>
                  <TableHead>Hours</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{formatDate(row.date)}</TableCell>
                    {isHr ? (
                      <TableCell>
                        {row.employee
                          ? `${row.employee.employeeCode} · ${fullName(row.employee.firstName, row.employee.lastName)}`
                          : "—"}
                      </TableCell>
                    ) : null}
                    <TableCell>{row.checkIn ? formatDate(row.checkIn, true) : "—"}</TableCell>
                    <TableCell>{row.checkOut ? formatDate(row.checkOut, true) : "—"}</TableCell>
                    <TableCell>{formatHoursHHMM(row.totalHours)}</TableCell>
                    <TableCell>
                      <Badge variant={statusBadgeVariant(row.status)}>
                        {formatStatusLabel(row.status)}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Mark attendance"
        description="Select one or more employees and apply the same attendance for the date."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button form="manual-attendance" type="submit" loading={saving}>
              Save{form.employeeIds.length ? ` (${form.employeeIds.length})` : ""}
            </Button>
          </>
        }
      >
        <form id="manual-attendance" onSubmit={submitManual} className="space-y-3">
          {formError ? <Alert variant="error">{formError}</Alert> : null}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <Label>Employees</Label>
              {form.employeeIds.length > 0 ? (
                <button
                  type="button"
                  className="text-xs font-medium text-slate-600 hover:underline"
                  onClick={clearSelectedEmployees}
                >
                  Clear selection
                </button>
              ) : null}
            </div>
            <div ref={employeePickerRef} className="relative z-20">
              <Input
                placeholder="Click to search & select employees…"
                value={employeeSearch}
                onChange={(e) => {
                  setEmployeeSearch(e.target.value);
                  setEmployeeListOpen(true);
                }}
                onFocus={() => setEmployeeListOpen(true)}
                onClick={() => setEmployeeListOpen(true)}
                autoComplete="off"
              />
              {employeeListOpen ? (
                <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
                    <p className="text-xs text-slate-500">
                      Showing up to 8 at a time · scroll for more
                    </p>
                    <div className="flex gap-2 text-xs">
                      <button
                        type="button"
                        className="font-medium text-primary hover:underline"
                        onClick={selectAllFiltered}
                      >
                        Select all{employeeSearch ? " filtered" : ""}
                      </button>
                      <button
                        type="button"
                        className="font-medium text-slate-600 hover:underline"
                        onClick={() => setEmployeeListOpen(false)}
                      >
                        Done
                      </button>
                    </div>
                  </div>
                  <div className="max-h-[19rem] space-y-0.5 overflow-y-auto p-2">
                    {filteredEmployees.length === 0 ? (
                      <p className="px-1 py-2 text-sm text-slate-500">No employees match.</p>
                    ) : (
                      filteredEmployees.map((emp) => {
                        const checked = form.employeeIds.includes(emp.id);
                        return (
                          <label
                            key={emp.id}
                            className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-50 ${
                              checked ? "bg-slate-50" : ""
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleEmployee(emp.id)}
                            />
                            <span className="font-medium text-slate-800">
                              {emp.employeeCode}
                            </span>
                            <span className="text-slate-600">
                              {fullName(emp.firstName, emp.lastName)}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : null}
            </div>
            {selectedEmployees.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedEmployees.map((emp) => (
                  <button
                    key={emp.id}
                    type="button"
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                    onClick={() => toggleEmployee(emp.id)}
                    title="Remove"
                  >
                    {emp.employeeCode} · {fullName(emp.firstName, emp.lastName)}
                    <span className="text-slate-400">×</span>
                  </button>
                ))}
              </div>
            ) : null}
            <p className="mt-1 text-xs text-slate-500">
              {form.employeeIds.length} selected
              {!employeeListOpen ? " · click search to open employee dropdown" : ""}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Date</Label>
              <Input
                type="date"
                required
                value={form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              />
            </div>
            <div>
              <Label>Status</Label>
              <Select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
              >
                {[
                  "PRESENT",
                  "ABSENT",
                  "HALF_DAY",
                  "LATE",
                  "ON_LEAVE",
                  "SHORT_LEAVE",
                  "WORK_FROM_HOME",
                  "HOLIDAY",
                  "WEEKLY_OFF",
                ].map((s) => (
                  <option key={s} value={s}>
                    {formatStatusLabel(s)}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Check in</Label>
              <Input
                type="time"
                value={form.checkIn}
                onChange={(e) => setForm((f) => ({ ...f, checkIn: e.target.value }))}
              />
            </div>
            <div>
              <Label>Check out</Label>
              <Input
                type="time"
                value={form.checkOut}
                onChange={(e) => setForm((f) => ({ ...f, checkOut: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label>Notes</Label>
            <Input
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Optional reason"
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Export monthly attendance"
        description="Download a calendar matrix Excel — one row per employee with date columns and leave totals."
        footer={
          <>
            <Button variant="secondary" onClick={() => setExportOpen(false)}>
              Cancel
            </Button>
            <Button loading={exporting} onClick={() => void exportMonthlyReport()}>
              <FileSpreadsheet className="h-4 w-4" />
              Export to Excel
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {exportError ? <Alert variant="error">{exportError}</Alert> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Month</Label>
              <Select value={exportMonth} onChange={(e) => setExportMonth(e.target.value)}>
                {[
                  "January",
                  "February",
                  "March",
                  "April",
                  "May",
                  "June",
                  "July",
                  "August",
                  "September",
                  "October",
                  "November",
                  "December",
                ].map((label, idx) => (
                  <option key={label} value={String(idx + 1)}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Year</Label>
              <Select value={exportYear} onChange={(e) => setExportYear(e.target.value)}>
                {exportYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Department</Label>
              <Select
                value={exportDepartmentId}
                onChange={(e) => {
                  setExportDepartmentId(e.target.value);
                  setExportEmployeeId("");
                }}
              >
                <option value="">All departments</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Employee</Label>
              <Select
                value={exportEmployeeId}
                onChange={(e) => setExportEmployeeId(e.target.value)}
              >
                <option value="">All employees</option>
                {exportEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.employeeCode} — {fullName(emp.firstName, emp.lastName)}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Status codes: P, CL, ML, SL, HD, A, WO, PH, UL. Sundays, Group A/B alternate
            Saturdays, overrides, and public holidays are applied per employee. Employee ID and
            Name columns stay frozen.
          </p>
        </div>
      </Modal>
    </div>
  );
}
