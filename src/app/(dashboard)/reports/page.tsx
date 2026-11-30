"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { fetchBlob, fetchJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { PageLoader } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type ReportRow = {
  employeeId?: string;
  employeeName?: string;
  department?: string;
  designation?: string;
  presentDays?: number;
  absentDays?: number;
  halfDays?: number;
  paidLeaves?: number;
  unpaidLeaves?: number;
  lateArrivals?: number;
  totalWorkingHours?: number | string;
  attendancePercentage?: number | string;
  leaveDays?: number;
};

type Department = { id: number; name: string };

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const now = new Date();
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [departmentId, setDepartmentId] = useState("");
  const [departments, setDepartments] = useState<Department[]>([]);
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<"excel" | "pdf" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const data = await fetchJson<Department[] | { items?: Department[] }>(
          "/api/departments",
          { cacheTtlMs: REF_CACHE_TTL_MS }
        );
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
        month,
        year,
        format: "json",
      });
      if (departmentId) params.set("departmentId", departmentId);
      const data = await fetchJson<{ rows?: ReportRow[]; items?: ReportRow[] }>(
        `/api/reports/monthly?${params}`,
        { cacheTtlMs: LIST_CACHE_TTL_MS }
      );
      setRows(data.rows || data.items || []);
      setLoaded(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load report");
      setRows([]);
      setLoaded(true);
    } finally {
      setLoading(false);
    }
  }, [month, year, departmentId]);

  async function exportFile(format: "excel" | "pdf") {
    setExporting(format);
    setError(null);
    try {
      const params = new URLSearchParams({
        month,
        year,
        format,
      });
      if (departmentId) params.set("departmentId", departmentId);
      const blob = await fetchBlob(`/api/reports/monthly?${params}`);
      downloadBlob(
        blob,
        `monthly-report-${year}-${month.padStart(2, "0")}.${format === "excel" ? "xlsx" : "pdf"}`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Export failed");
    } finally {
      setExporting(null);
    }
  }

  const years = Array.from({ length: 6 }, (_, i) => String(now.getFullYear() - i));

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Reports</h2>
          <p className="text-sm text-slate-500">Monthly attendance and workforce reports.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            loading={exporting === "excel"}
            onClick={() => void exportFile("excel")}
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Excel
          </Button>
          <Button
            variant="secondary"
            loading={exporting === "pdf"}
            onClick={() => void exportFile("pdf")}
          >
            <FileText className="h-4 w-4" />
            Export PDF
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium text-slate-600">Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label>Month</Label>
              <Select value={month} onChange={(e) => setMonth(e.target.value)}>
                {Array.from({ length: 12 }, (_, i) => {
                  const m = String(i + 1);
                  return (
                    <option key={m} value={m}>
                      {new Date(2000, i, 1).toLocaleString("en", { month: "long" })}
                    </option>
                  );
                })}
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
              <Label>Department</Label>
              <Select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                <option value="">All</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-end">
              <Button className="w-full" onClick={() => void load()} loading={loading}>
                <Download className="h-4 w-4" />
                Generate
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {error ? <Alert variant="error">{error}</Alert> : null}

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <PageLoader label="Generating report..." />
          ) : !loaded ? (
            <div className="p-5">
              <EmptyState
                title="Choose filters and generate"
                description="Run a monthly report to preview attendance summaries."
              />
            </div>
          ) : rows.length === 0 ? (
            <div className="p-5">
              <EmptyState title="No rows for this period" />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Present</TableHead>
                  <TableHead>Absent</TableHead>
                  <TableHead>Half</TableHead>
                  <TableHead>Leave</TableHead>
                  <TableHead>Late</TableHead>
                  <TableHead>Hours</TableHead>
                  <TableHead>%</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, idx) => (
                  <TableRow key={`${row.employeeId}-${idx}`}>
                    <TableCell className="font-medium">
                      <div>
                        {row.employeeName || "—"}
                        <p className="text-xs text-slate-500">{row.employeeId}</p>
                      </div>
                    </TableCell>
                    <TableCell>{row.department || "—"}</TableCell>
                    <TableCell>{row.presentDays ?? "—"}</TableCell>
                    <TableCell>{row.absentDays ?? "—"}</TableCell>
                    <TableCell>{row.halfDays ?? "—"}</TableCell>
                    <TableCell>
                      {(Number(row.paidLeaves || 0) + Number(row.unpaidLeaves || 0)) ||
                        row.leaveDays ||
                        "—"}
                    </TableCell>
                    <TableCell>{row.lateArrivals ?? "—"}</TableCell>
                    <TableCell>{row.totalWorkingHours ?? "—"}</TableCell>
                    <TableCell>{row.attendancePercentage ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
