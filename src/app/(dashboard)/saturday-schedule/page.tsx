"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, Users } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { PageLoader } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

type SaturdayPreview = {
  date: string;
  label: string;
  groupA: "Working" | "Holiday";
  groupB: "Working" | "Holiday";
};

type AssignmentRow = {
  employeeId: number;
  employeeCode: string;
  name: string;
  department: string;
  group: "GROUP_A" | "GROUP_B" | null;
  groupLabel: string;
  nextSaturdays: Array<{ date: string; status: string; overridden: boolean }>;
};

type OverrideRow = {
  id: number;
  employeeId: number;
  employeeCode: string;
  name: string;
  date: string;
  isWorking: boolean;
  reason: string | null;
};

type Department = { id: number; name: string };

export default function SaturdaySchedulePage() {
  const now = new Date();
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [groupFilter, setGroupFilter] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [departments, setDepartments] = useState<Department[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [saturdays, setSaturdays] = useState<SaturdayPreview[]>([]);
  const [overrides, setOverrides] = useState<OverrideRow[]>([]);
  const [counts, setCounts] = useState({ groupA: 0, groupB: 0, unassigned: 0 });
  const [anchor, setAnchor] = useState("2026-12-05");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignGroup, setAssignGroup] = useState<"GROUP_A" | "GROUP_B" | "UNASSIGNED">("GROUP_A");
  const [assignNotes, setAssignNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideForm, setOverrideForm] = useState({
    employeeId: "",
    date: "",
    isWorking: "true",
    reason: "",
  });

  const years = useMemo(
    () => Array.from({ length: 6 }, (_, i) => String(now.getFullYear() - 1 + i)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    (async () => {
      try {
        const data = await fetchJson<Department[] | { items?: Department[] }>("/api/departments", {
          cacheTtlMs: REF_CACHE_TTL_MS,
        });
        setDepartments(Array.isArray(data) ? data : data.items || []);
      } catch {
        /* optional */
      }
    })();
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        view: "assignments",
        month,
        year,
      });
      if (groupFilter) params.set("group", groupFilter);
      if (departmentId) params.set("departmentId", departmentId);
      const data = await fetchJson<{
        anchor?: string;
        assignments?: AssignmentRow[];
        saturdays?: SaturdayPreview[];
        overrides?: OverrideRow[];
        counts?: { groupA: number; groupB: number; unassigned: number };
      }>(`/api/saturday-schedule?${params}`, { cacheTtlMs: LIST_CACHE_TTL_MS });
      setAnchor(data.anchor || "2026-12-05");
      setAssignments(data.assignments || []);
      setSaturdays(data.saturdays || []);
      setOverrides(data.overrides || []);
      setCounts(data.counts || { groupA: 0, groupB: 0, unassigned: 0 });
      setSelected([]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load schedule");
    } finally {
      setLoading(false);
    }
  }, [month, year, groupFilter, departmentId]);

  useEffect(() => {
    void load();
  }, [load]);

  function toggleSelect(id: number) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function selectAll() {
    setSelected(assignments.map((a) => a.employeeId));
  }

  async function saveAssignments() {
    if (!selected.length) {
      setError("Select at least one employee");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/saturday-schedule", {
        method: "POST",
        body: JSON.stringify({
          employeeIds: selected,
          group: assignGroup,
          notes: assignNotes || null,
        }),
      });
      setAssignOpen(false);
      setAssignNotes("");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save assignments");
    } finally {
      setSaving(false);
    }
  }

  async function saveOverride() {
    if (!overrideForm.employeeId || !overrideForm.date) {
      setError("Employee and Saturday date are required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/saturday-schedule/overrides", {
        method: "POST",
        body: JSON.stringify({
          employeeId: Number(overrideForm.employeeId),
          date: overrideForm.date,
          isWorking: overrideForm.isWorking === "true",
          reason: overrideForm.reason || null,
        }),
      });
      setOverrideOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save override");
    } finally {
      setSaving(false);
    }
  }

  async function removeOverride(id: number) {
    setSaving(true);
    try {
      await fetchJson(`/api/saturday-schedule/overrides?id=${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to remove override");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Saturday Work Schedule</h2>
          <p className="text-sm text-slate-500">
            Manage Group A / Group B alternate Saturdays. Anchor: {anchor} (Group A working).
            Sundays are always holidays.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={!selected.length}
            onClick={() => setAssignOpen(true)}
          >
            <Users className="h-4 w-4" />
            Assign group ({selected.length})
          </Button>
          <Button variant="secondary" onClick={() => setOverrideOpen(true)}>
            Override Saturday
          </Button>
        </div>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wide text-slate-500">Group A</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">{counts.groupA}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wide text-slate-500">Group B</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">{counts.groupB}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wide text-slate-500">Unassigned</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">{counts.unassigned}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium text-slate-600">
            Month-wise Saturday rotation
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <Label>Month</Label>
              <Select value={month} onChange={(e) => setMonth(e.target.value)}>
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
              <Select value={year} onChange={(e) => setYear(e.target.value)}>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Group</Label>
              <Select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
                <option value="">All</option>
                <option value="GROUP_A">Group A</option>
                <option value="GROUP_B">Group B</option>
                <option value="UNASSIGNED">Unassigned</option>
              </Select>
            </div>
            <div>
              <Label>Department</Label>
              <Select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                <option value="">All departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-end">
              <Button variant="secondary" className="w-full" onClick={() => void load()}>
                Refresh
              </Button>
            </div>
          </div>

          {saturdays.length ? (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Saturday Date</TableHead>
                    <TableHead>Group A</TableHead>
                    <TableHead>Group B</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {saturdays.map((s) => (
                    <TableRow key={s.date}>
                      <TableCell>{s.label}</TableCell>
                      <TableCell>
                        <Badge variant={s.groupA === "Working" ? "success" : "muted"}>
                          {s.groupA}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={s.groupB === "Working" ? "success" : "muted"}>
                          {s.groupB}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="No Saturdays"
              description="No Saturdays found for this month."
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="text-sm font-medium text-slate-600">Employee assignments</CardTitle>
          <Button variant="secondary" size="sm" onClick={selectAll}>
            Select all
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <PageLoader />
          ) : assignments.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={Users}
                title="No employees"
                description="Adjust filters or add active employees."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10"></TableHead>
                  <TableHead>Employee</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Group</TableHead>
                  <TableHead>Next Saturdays</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {assignments.map((row) => (
                  <TableRow key={row.employeeId}>
                    <TableCell>
                      <input
                        type="checkbox"
                        checked={selected.includes(row.employeeId)}
                        onChange={() => toggleSelect(row.employeeId)}
                      />
                    </TableCell>
                    <TableCell>
                      {row.employeeCode} · {row.name}
                    </TableCell>
                    <TableCell>{row.department}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          row.group === "GROUP_A"
                            ? "success"
                            : row.group === "GROUP_B"
                              ? "warning"
                              : "muted"
                        }
                      >
                        {row.groupLabel}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {row.nextSaturdays.map((s) => (
                          <span
                            key={s.date}
                            className={`rounded px-1.5 py-0.5 text-[11px] ${
                              s.status === "WORKING"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                            title={s.overridden ? "Manual override" : undefined}
                          >
                            {s.date.slice(5)} {s.status === "WORKING" ? "W" : "H"}
                            {s.overridden ? "*" : ""}
                          </span>
                        ))}
                      </div>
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
          <CardTitle className="text-sm font-medium text-slate-600">
            Manual Saturday overrides (this month)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {overrides.length === 0 ? (
            <div className="p-5 text-sm text-slate-500">No overrides for this month.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overrides.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell>
                      {o.employeeCode} · {o.name}
                    </TableCell>
                    <TableCell>{o.date}</TableCell>
                    <TableCell>{o.isWorking ? "Working" : "Holiday"}</TableCell>
                    <TableCell>{o.reason || "—"}</TableCell>
                    <TableCell>
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={saving}
                        onClick={() => void removeOverride(o.id)}
                      >
                        Remove
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Modal
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        title="Assign Saturday group"
        description={`Assign ${selected.length} selected employee(s) to a group. Rotation starts from ${anchor}.`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button loading={saving} onClick={() => void saveAssignments()}>
              Save assignment
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Group</Label>
            <Select
              value={assignGroup}
              onChange={(e) =>
                setAssignGroup(e.target.value as "GROUP_A" | "GROUP_B" | "UNASSIGNED")
              }
            >
              <option value="GROUP_A">Group A</option>
              <option value="GROUP_B">Group B</option>
              <option value="UNASSIGNED">Unassigned (company policy)</option>
            </Select>
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea
              value={assignNotes}
              onChange={(e) => setAssignNotes(e.target.value)}
              placeholder="Optional"
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={overrideOpen}
        onClose={() => setOverrideOpen(false)}
        title="Override Saturday status"
        description="One-off override for a single employee/Saturday. Does not change the rotation cycle."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOverrideOpen(false)}>
              Cancel
            </Button>
            <Button loading={saving} onClick={() => void saveOverride()}>
              Save override
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Employee</Label>
            <Select
              value={overrideForm.employeeId}
              onChange={(e) => setOverrideForm((f) => ({ ...f, employeeId: e.target.value }))}
            >
              <option value="">Select employee</option>
              {assignments.map((a) => (
                <option key={a.employeeId} value={a.employeeId}>
                  {a.employeeCode} — {a.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Saturday date</Label>
            <Select
              value={overrideForm.date}
              onChange={(e) => setOverrideForm((f) => ({ ...f, date: e.target.value }))}
            >
              <option value="">Select Saturday</option>
              {saturdays.map((s) => (
                <option key={s.date} value={s.date}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Status</Label>
            <Select
              value={overrideForm.isWorking}
              onChange={(e) => setOverrideForm((f) => ({ ...f, isWorking: e.target.value }))}
            >
              <option value="true">Working</option>
              <option value="false">Holiday</option>
            </Select>
          </div>
          <div>
            <Label>Reason</Label>
            <Input
              value={overrideForm.reason}
              onChange={(e) => setOverrideForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="Optional"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
