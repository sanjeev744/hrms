"use client";

import { useEffect, useState } from "react";
import { fetchJson, fetchBlob, ApiError } from "@/lib/api-client";
import { fullName } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const REPORT_TYPES = [
  { value: "register", label: "Monthly salary register" },
  { value: "department", label: "Department-wise expenses" },
  { value: "cost", label: "Monthly payroll cost" },
  { value: "attendance_deductions", label: "Attendance deduction report" },
  { value: "unpaid_leave", label: "Unpaid leave deduction report" },
  { value: "bonuses", label: "Bonus and incentive report" },
  { value: "pending", label: "Pending salary payments" },
  { value: "history", label: "Employee-wise salary history" },
];

export default function PayrollReportsPage() {
  const now = new Date();
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [type, setType] = useState("register");
  const [employeeId, setEmployeeId] = useState("");
  const [employees, setEmployees] = useState<any[]>([]);
  const [rows, setRows] = useState<any[]>([]);
  const [totals, setTotals] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetchJson<{ items: any[] }>("/api/employees?lite=1&pageSize=100", {
      cacheTtlMs: 45_000,
    })
      .then((d) => setEmployees(d.items || []))
      .catch(() => setEmployees([]));
  }, []);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ year, month, type });
      if (employeeId) params.set("employeeId", employeeId);
      const data = await fetchJson<{ rows: any[]; totals?: any }>(
        `/api/payroll/reports?${params}`
      );
      setRows(data.rows || []);
      setTotals(data.totals || null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load report");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  async function exportFile(format: "excel" | "pdf") {
    const params = new URLSearchParams({ year, month, type, format });
    if (employeeId) params.set("employeeId", employeeId);
    const blob = await fetchBlob(`/api/payroll/reports?${params}`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payroll-${type}-${year}-${month}.${format === "excel" ? "xlsx" : "pdf"}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns = rows.length ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Payroll Reports</h1>
        <p className="text-sm text-muted-foreground">Export salary registers and deduction reports</p>
      </div>

      <Card>
        <CardContent className="grid gap-3 p-4 md:grid-cols-6">
          <div>
            <Label>Report</Label>
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              {REPORT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Month</Label>
            <Select value={month} onChange={(e) => setMonth(e.target.value)}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {new Date(2000, i, 1).toLocaleString("en", { month: "long" })}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Year</Label>
            <Select value={year} onChange={(e) => setYear(e.target.value)}>
              {[now.getFullYear(), now.getFullYear() - 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Employee (history)</Label>
            <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">All / optional</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.employeeCode} — {fullName(e.firstName, e.lastName)}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-end">
            <Button className="w-full" onClick={() => load()}>
              Generate
            </Button>
          </div>
          <div className="flex items-end gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => exportFile("excel")}>
              Excel
            </Button>
            <Button variant="secondary" className="flex-1" onClick={() => exportFile("pdf")}>
              PDF
            </Button>
          </div>
        </CardContent>
      </Card>

      {error ? <Alert variant="error">{error}</Alert> : null}

      {totals ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="p-4 text-sm">
              Records: <span className="font-semibold">{totals.count}</span>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-sm">
              Gross: <span className="font-semibold">₹{Number(totals.totalGross).toLocaleString("en-IN")}</span>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-sm">
              Net: <span className="font-semibold">₹{Number(totals.totalNet).toLocaleString("en-IN")}</span>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Results</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Spinner />
          ) : rows.length === 0 ? (
            <EmptyState title="No data" description="Select filters and generate a report." />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {columns.map((c) => (
                      <TableHead key={c}>{c}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r, idx) => (
                    <TableRow key={idx}>
                      {columns.map((c) => (
                        <TableCell key={c}>{String(r[c] ?? "")}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
