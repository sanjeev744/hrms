"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { CalendarDays, Plus } from "lucide-react";
import { fetchJson, peekCachedJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { useSession } from "@/hooks/use-session";
import { dateInputValue, formatDate, fullName } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { PageLoader, Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

const tabFallback = () => (
  <div className="flex justify-center py-16">
    <Spinner />
  </div>
);

const LeaveDashboard = dynamic(
  () => import("@/components/leaves/leave-dashboard").then((m) => m.LeaveDashboard),
  { ssr: false, loading: tabFallback }
);
const LeavePolicyPanel = dynamic(
  () => import("@/components/leaves/leave-policy-panel").then((m) => m.LeavePolicyPanel),
  { ssr: false, loading: tabFallback }
);
const ShortLeavePanel = dynamic(
  () => import("@/components/leaves/short-leave-panel").then((m) => m.ShortLeavePanel),
  { ssr: false, loading: tabFallback }
);
const LateArrivalsPanel = dynamic(
  () => import("@/components/leaves/late-arrivals-panel").then((m) => m.LateArrivalsPanel),
  { ssr: false, loading: tabFallback }
);
const WfhPanel = dynamic(
  () => import("@/components/leaves/wfh-panel").then((m) => m.WfhPanel),
  { ssr: false, loading: tabFallback }
);

type Tab =
  | "dashboard"
  | "requests"
  | "short"
  | "late"
  | "wfh"
  | "policy"
  | "reports";

type LeaveType = { id: number; name: string; code: string };
type LeaveRow = {
  id: number;
  startDate: string;
  endDate: string;
  dayType: string;
  totalDays: number | string;
  reason: string;
  status: string;
  reviewRemarks?: string | null;
  noticeCompliant?: boolean;
  noticeDays?: number | null;
  sandwichAppliedDays?: number | string | null;
  sandwichWeeklyOffDays?: number | string | null;
  sandwichTotalDays?: number | string | null;
  sandwichUsesBalance?: boolean;
  leaveType?: LeaveType;
  employee?: { id: number; firstName: string; lastName: string; employeeCode: string };
  sandwichRecord?: {
    appliedLeaveDays: number | string;
    includedWeeklyOffDays: number | string;
    totalCalculatedDays: number | string;
    deductionPreview?: string | null;
    hrConfirmed?: boolean;
  } | null;
};

type ReportRow = {
  employeeCode?: string;
  firstName?: string;
  lastName?: string;
  leaveType?: string;
  allocated?: number | string;
  used?: number | string;
  pending?: number | string;
  available?: number | string;
};

export default function LeavesPage() {
  const { user } = useSession();
  const isHr = user?.role === "SUPER_ADMIN" || user?.role === "HR_MANAGER";
  const [tab, setTab] = useState<Tab>("dashboard");
  const [items, setItems] = useState<LeaveRow[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState<LeaveRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [remarks, setRemarks] = useState("");
  const [confirmSandwich, setConfirmSandwich] = useState(true);
  const [form, setForm] = useState({
    leaveTypeId: "",
    startDate: dateInputValue(new Date()),
    endDate: dateInputValue(new Date()),
    dayType: "FULL_DAY",
    reason: "",
  });
  const [reportRows, setReportRows] = useState<ReportRow[]>([]);
  const [reportLoading, setReportLoading] = useState(false);

  const tabs: { key: Tab; label: string; hrOnly?: boolean }[] = [
    { key: "dashboard", label: "Dashboard" },
    { key: "requests", label: "Leave requests" },
    { key: "short", label: "Short leave" },
    { key: "late", label: "Late arrivals" },
    { key: "wfh", label: "Work from home" },
    { key: "policy", label: "Company policy" },
    { key: "reports", label: "Reports", hrOnly: true },
  ];

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    const url = `/api/leaves?${params}`;
    type LeavePayload = { items?: LeaveRow[]; leaves?: LeaveRow[] };
    const cached = peekCachedJson<LeavePayload>(url);
    if (cached) {
      setItems(cached.items || cached.leaves || []);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await fetchJson<LeavePayload>(url, { cacheTtlMs: LIST_CACHE_TTL_MS });
      setItems(data.items || data.leaves || []);
    } catch (err) {
      if (!cached) {
        setError(err instanceof ApiError ? err.message : "Failed to load leaves");
      }
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    if (tab === "requests") void load();
  }, [load, tab]);

  useEffect(() => {
    (async () => {
      try {
        const data = await fetchJson<LeaveType[] | { items?: LeaveType[]; leaveTypes?: LeaveType[] }>(
          "/api/leaves/types",
          { cacheTtlMs: REF_CACHE_TTL_MS }
        );
        setLeaveTypes(Array.isArray(data) ? data : data.items || data.leaveTypes || []);
      } catch {
        /* optional */
      }
    })();
  }, []);

  useEffect(() => {
    if (tab !== "reports" || !isHr) return;
    setReportLoading(true);
    void fetchJson<{
      balances?: Array<{
        available: number;
        allocated: number | string;
        used: number | string;
        pending: number | string;
        leaveType?: { name: string };
        employee?: {
          employeeCode: string;
          firstName: string;
          lastName: string;
        };
      }>;
    }>("/api/leaves/reports?type=annual", { cacheTtlMs: LIST_CACHE_TTL_MS })
      .then((d) =>
        setReportRows(
          (d.balances || []).map((b) => ({
            employeeCode: b.employee?.employeeCode,
            firstName: b.employee?.firstName,
            lastName: b.employee?.lastName,
            leaveType: b.leaveType?.name,
            allocated: b.allocated,
            used: b.used,
            pending: b.pending,
            available: b.available,
          }))
        )
      )
      .catch(() => setReportRows([]))
      .finally(() => setReportLoading(false));
  }, [tab, isHr]);

  async function applyLeave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      await fetchJson("/api/leaves", {
        method: "POST",
        body: JSON.stringify({
          leaveTypeId: Number(form.leaveTypeId),
          startDate: form.startDate,
          endDate: form.endDate,
          dayType: form.dayType,
          reason: form.reason,
        }),
      });
      setApplyOpen(false);
      setForm((f) => ({ ...f, reason: "" }));
      setTab("requests");
      await load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to apply leave");
    } finally {
      setSaving(false);
    }
  }

  async function review(action: "approve" | "reject") {
    if (!reviewOpen) return;
    setSaving(true);
    setFormError(null);
    try {
      await fetchJson(`/api/leaves/${reviewOpen.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          action,
          reviewRemarks: remarks,
          confirmSandwich: action === "approve" ? confirmSandwich : undefined,
        }),
      });
      setReviewOpen(null);
      setRemarks("");
      await load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Action failed");
    } finally {
      setSaving(false);
    }
  }

  function exportCsv() {
    const header = ["Employee", "Code", "Leave type", "Allocated", "Used", "Pending", "Available"];
    const lines = reportRows.map((r) =>
      [
        fullName(r.firstName || "", r.lastName || ""),
        r.employeeCode || "",
        r.leaveType || "",
        r.allocated ?? "",
        r.used ?? "",
        r.pending ?? "",
        r.available ?? "",
      ]
        .map((c) => `"${String(c).replaceAll('"', '""')}"`)
        .join(",")
    );
    const blob = new Blob([[header.join(","), ...lines].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `leave-report-${dateInputValue(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const selectedType = leaveTypes.find((t) => String(t.id) === form.leaveTypeId);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Leaves</h2>
          <p className="text-sm text-slate-500">
            Company leave policy, balances, short leave, late arrivals, and WFH.
          </p>
        </div>
        {tab === "requests" ? (
          <Button onClick={() => setApplyOpen(true)}>
            <Plus className="h-4 w-4" />
            Apply leave
          </Button>
        ) : null}
      </div>

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {tabs
          .filter((t) => !t.hrOnly || isHr)
          .map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                tab === t.key ? "bg-primary text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {tab === "dashboard" ? <LeaveDashboard isHr={isHr} employeeId={user?.employeeId} /> : null}
      {tab === "short" ? <ShortLeavePanel isHr={isHr} /> : null}
      {tab === "late" ? <LateArrivalsPanel isHr={isHr} /> : null}
      {tab === "wfh" ? <WfhPanel isHr={isHr} /> : null}
      {tab === "policy" ? <LeavePolicyPanel isHr={isHr} /> : null}

      {tab === "reports" && isHr ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold">Leave balances report</h3>
              <p className="text-sm text-slate-500">Annual leave year balances for all employees.</p>
            </div>
            <Button variant="secondary" onClick={exportCsv} disabled={!reportRows.length}>
              Export Excel (CSV)
            </Button>
          </div>
          <Card>
            <CardContent className="p-0">
              {reportLoading ? (
                <PageLoader />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Allocated</TableHead>
                      <TableHead>Used</TableHead>
                      <TableHead>Pending</TableHead>
                      <TableHead>Available</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reportRows.map((r, i) => (
                      <TableRow key={i}>
                        <TableCell>
                          {r.employeeCode} · {fullName(r.firstName || "", r.lastName || "")}
                        </TableCell>
                        <TableCell>{r.leaveType}</TableCell>
                        <TableCell>{r.allocated}</TableCell>
                        <TableCell>{r.used}</TableCell>
                        <TableCell>{r.pending}</TableCell>
                        <TableCell>{r.available}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "requests" ? (
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle className="text-sm font-medium text-slate-600">Filter by status</CardTitle>
            <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              {["PENDING", "APPROVED", "REJECTED", "CANCELLED"].map((s) => (
                <option key={s} value={s}>
                  {formatStatusLabel(s)}
                </option>
              ))}
            </Select>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <PageLoader />
            ) : error ? (
              <div className="p-5">
                <Alert variant="error">{error}</Alert>
              </div>
            ) : items.length === 0 ? (
              <div className="p-5">
                <EmptyState icon={CalendarDays} title="No leave requests" />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    {isHr ? <TableHead>Employee</TableHead> : null}
                    <TableHead>Type</TableHead>
                    <TableHead>From</TableHead>
                    <TableHead>To</TableHead>
                    <TableHead>Days</TableHead>
                    <TableHead>Flags</TableHead>
                    <TableHead>Status</TableHead>
                    {isHr ? <TableHead></TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((row) => (
                    <TableRow key={row.id}>
                      {isHr ? (
                        <TableCell>
                          {row.employee
                            ? fullName(row.employee.firstName, row.employee.lastName)
                            : "—"}
                        </TableCell>
                      ) : null}
                      <TableCell>{row.leaveType?.name || "—"}</TableCell>
                      <TableCell>{formatDate(row.startDate)}</TableCell>
                      <TableCell>{formatDate(row.endDate)}</TableCell>
                      <TableCell>{row.totalDays}</TableCell>
                      <TableCell className="space-x-1">
                        {row.noticeCompliant === false ? (
                          <Badge variant="warning">Notice</Badge>
                        ) : null}
                        {Number(row.sandwichWeeklyOffDays || 0) > 0 || row.sandwichRecord ? (
                          <Badge variant="info">Sandwich</Badge>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(row.status)}>
                          {formatStatusLabel(row.status)}
                        </Badge>
                      </TableCell>
                      {isHr ? (
                        <TableCell className="text-right">
                          {row.status === "PENDING" ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                setFormError(null);
                                setRemarks("");
                                setConfirmSandwich(true);
                                try {
                                  const detail = await fetchJson<LeaveRow>(
                                    `/api/leaves/${row.id}`
                                  );
                                  setReviewOpen(detail);
                                } catch {
                                  setReviewOpen(row);
                                }
                              }}
                            >
                              Review
                            </Button>
                          ) : null}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Modal
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        title="Apply for leave"
        footer={
          <>
            <Button variant="secondary" onClick={() => setApplyOpen(false)}>
              Cancel
            </Button>
            <Button form="apply-leave" type="submit" loading={saving}>
              Submit
            </Button>
          </>
        }
      >
        <form id="apply-leave" onSubmit={applyLeave} className="space-y-3">
          {formError && applyOpen ? <Alert variant="error">{formError}</Alert> : null}
          {selectedType?.code === "CL" ? (
            <Alert variant="info">
              Casual leave requires at least 5 working days&apos; notice (14 if more than 2 days).
              HR may override with remarks.
            </Alert>
          ) : null}
          <div>
            <Label>Leave type</Label>
            <Select
              required
              value={form.leaveTypeId}
              onChange={(e) => setForm((f) => ({ ...f, leaveTypeId: e.target.value }))}
            >
              <option value="">Select type</option>
              {leaveTypes.map((lt) => (
                <option key={lt.id} value={lt.id}>
                  {lt.name} ({lt.code})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Start date</Label>
              <Input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
              />
            </div>
            <div>
              <Label>End date</Label>
              <Input
                type="date"
                required
                value={form.endDate}
                onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label>Day type</Label>
            <Select
              value={form.dayType}
              onChange={(e) => setForm((f) => ({ ...f, dayType: e.target.value }))}
            >
              <option value="FULL_DAY">Full day</option>
              <option value="HALF_DAY">Half day</option>
            </Select>
          </div>
          <div>
            <Label>Reason</Label>
            <Textarea
              required
              value={form.reason}
              onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={!!reviewOpen}
        onClose={() => setReviewOpen(null)}
        title="Review leave request"
        description={
          reviewOpen
            ? `${reviewOpen.leaveType?.name || "Leave"} · ${formatDate(reviewOpen.startDate)} – ${formatDate(reviewOpen.endDate)}`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setReviewOpen(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={saving} onClick={() => void review("reject")}>
              Reject
            </Button>
            <Button loading={saving} onClick={() => void review("approve")}>
              Approve
            </Button>
          </>
        }
      >
        {formError && reviewOpen ? <Alert variant="error">{formError}</Alert> : null}
        {reviewOpen ? (
          <div className="space-y-3 text-sm">
            <p className="text-slate-600">
              <span className="font-medium text-slate-800">Reason:</span> {reviewOpen.reason}
            </p>
            {reviewOpen.noticeCompliant === false ? (
              <Alert variant="warning">
                Notice period not met ({reviewOpen.noticeDays ?? "—"} working days available).
              </Alert>
            ) : null}
            {reviewOpen.sandwichRecord || Number(reviewOpen.sandwichWeeklyOffDays || 0) > 0 ? (
              <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sky-950">
                <div className="font-medium">Sandwich leave evaluation</div>
                <ul className="mt-1 list-disc pl-5 text-xs">
                  <li>
                    Applied leave days:{" "}
                    {reviewOpen.sandwichRecord?.appliedLeaveDays ??
                      reviewOpen.sandwichAppliedDays ??
                      reviewOpen.totalDays}
                  </li>
                  <li>
                    Included weekly offs:{" "}
                    {reviewOpen.sandwichRecord?.includedWeeklyOffDays ??
                      reviewOpen.sandwichWeeklyOffDays ??
                      0}
                  </li>
                  <li>
                    Total calculated days:{" "}
                    {reviewOpen.sandwichRecord?.totalCalculatedDays ??
                      reviewOpen.sandwichTotalDays ??
                      reviewOpen.totalDays}
                  </li>
                  {reviewOpen.sandwichRecord?.deductionPreview ? (
                    <li>{reviewOpen.sandwichRecord.deductionPreview}</li>
                  ) : null}
                </ul>
                <label className="mt-2 flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={confirmSandwich}
                    onChange={(e) => setConfirmSandwich(e.target.checked)}
                  />
                  Confirm sandwich calculation on approve
                </label>
              </div>
            ) : null}
            <div>
              <Label>Remarks</Label>
              <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
