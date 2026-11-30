"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { fetchJson, fetchBlob, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS } from "@/lib/client-cache";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function MySalaryPage() {
  const [salaries, setSalaries] = useState<any[]>([]);
  const [payrolls, setPayrolls] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const [s, history] = await Promise.all([
          fetchJson<any[]>("/api/salaries", { cacheTtlMs: LIST_CACHE_TTL_MS }),
          fetchJson<{ items: any[] }>("/api/payroll?history=1&months=12", {
            cacheTtlMs: LIST_CACHE_TTL_MS,
          }),
        ]);
        setSalaries(s);
        setPayrolls(history.items || []);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load salary");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  async function downloadPayslip(id: number, year: number, month: number) {
    const blob = await fetchBlob(`/api/payroll/${id}/payslip?download=1`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payslip-${year}-${month}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const active = salaries.find((s) => s.status === "ACTIVE") || salaries[0];
  const latest = payrolls[0];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">My Salary</h1>
        <p className="text-sm text-muted-foreground">
          View your salary structure, deductions, and download payslips
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner /> Loading salary…
        </div>
      ) : null}

      {error ? <Alert variant="error">{error}</Alert> : null}

      {!loading && !active ? (
        <EmptyState title="Salary not configured" description="Contact HR for salary setup." />
      ) : null}

      {!loading && active ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="p-5">
              <div className="text-sm text-muted-foreground">Basic</div>
              <div className="text-xl font-semibold">
                ₹{Number(active.basicSalary).toLocaleString("en-IN")}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <div className="text-sm text-muted-foreground">HRA + Allowances</div>
              <div className="text-xl font-semibold">
                ₹
                {(Number(active.hra) + Number(active.otherAllowances)).toLocaleString("en-IN")}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <div className="text-sm text-muted-foreground">Monthly gross</div>
              <div className="text-xl font-semibold">
                ₹{Number(active.grossSalary).toLocaleString("en-IN")}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <div className="text-sm text-muted-foreground">Latest net</div>
              <div className="text-xl font-semibold text-primary">
                {latest
                  ? `₹${Number(latest.netSalary).toLocaleString("en-IN")}`
                  : "—"}
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {latest ? (
        <Card>
          <CardHeader>
            <CardTitle>
              Current month summary — {latest.month}/{latest.year}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3 text-sm">
            <div>
              <div className="text-muted-foreground">Attendance deductions</div>
              <div className="font-medium">
                ₹{Number(latest.attendanceDeductions).toLocaleString("en-IN")}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">Other deductions</div>
              <div className="font-medium">
                ₹{Number(latest.otherDeductions).toLocaleString("en-IN")}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">Payment status</div>
              <Badge variant={statusBadgeVariant(latest.paymentStatus)}>
                {formatStatusLabel(latest.paymentStatus)}
              </Badge>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Salary history</CardTitle>
        </CardHeader>
        <CardContent>
          {payrolls.length === 0 ? (
            <EmptyState title="No payslips yet" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Period</TableHead>
                  <TableHead>Gross</TableHead>
                  <TableHead>Deductions</TableHead>
                  <TableHead>Net</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payrolls.map((p) => (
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
                    <TableCell>
                      {["APPROVED", "LOCKED", "PAID", "REVIEWED"].includes(p.status) ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => downloadPayslip(p.id, p.year, p.month)}
                        >
                          <Download className="h-4 w-4" />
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
  );
}
