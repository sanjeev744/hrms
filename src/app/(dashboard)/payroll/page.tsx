"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Calculator, Download, FileText } from "lucide-react";
import { fetchJson, fetchBlob, peekCachedJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS } from "@/lib/client-cache";
import { fullName } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type PayrollRow = {
  id: number;
  year: number;
  month: number;
  grossSalary: string | number;
  attendanceDeductions: string | number;
  otherDeductions: string | number;
  totalEarnings: string | number;
  netSalary: string | number;
  status: string;
  paymentStatus: string;
  presentDays: string | number;
  paidLeaveDays?: string | number;
  unpaidLeaveDays: string | number;
  absentDays: string | number;
  halfDays: string | number;
  payableDays?: string | number;
  perDaySalary?: string | number;
  salaryDivisor?: string | number;
  employee: {
    id: number;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department?: { name: string } | null;
  };
};

export default function PayrollPage() {
  const now = new Date();
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [items, setItems] = useState<PayrollRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PayrollRow | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjust, setAdjust] = useState({
    type: "earning",
    category: "PERFORMANCE_BONUS",
    label: "",
    amount: "",
    remarks: "",
  });

  async function load() {
    const url = `/api/payroll?year=${year}&month=${month}&lite=1`;
    const cached = peekCachedJson<{ items: PayrollRow[] }>(url);
    if (cached?.items) {
      setItems(cached.items);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await fetchJson<{ items: PayrollRow[] }>(url, {
        cacheTtlMs: LIST_CACHE_TTL_MS,
      });
      setItems(data.items);
    } catch (err) {
      if (!cached) {
        setError(err instanceof ApiError ? err.message : "Failed to load payroll");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function generate() {
    setMessage(null);
    setError(null);
    setLoading(true);
    try {
      const data = await fetchJson<{ generated: number; errors: any[] }>("/api/payroll", {
        method: "POST",
        body: JSON.stringify({
          year: Number(year),
          month: Number(month),
          forceRecalculate: false,
        }),
      });
      setMessage(
        `Generated/updated ${data.generated} payroll record(s)${
          data.errors?.length ? ` · ${data.errors.length} skipped/errors` : ""
        }`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Generation failed");
    } finally {
      setLoading(false);
    }
  }

  async function openDetail(row: PayrollRow) {
    setSelected(row);
    const data = await fetchJson(`/api/payroll/${row.id}`);
    setDetail(data);
  }

  async function runAction(id: number, action: string, extra: Record<string, unknown> = {}) {
    setError(null);
    try {
      await fetchJson(`/api/payroll/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action, ...extra }),
      });
      setMessage(`Payroll ${action} successful`);
      await load();
      if (selected?.id === id) await openDetail(selected);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Action failed");
    }
  }

  async function downloadPayslip(id: number) {
    const blob = await fetchBlob(`/api/payroll/${id}/payslip?download=1`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payslip-${id}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function submitAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    const payload: any = {
      action: "adjust",
      remarks: adjust.remarks,
    };
    if (adjust.type === "earning") {
      payload.earning = {
        category: adjust.category,
        label: adjust.label || adjust.category,
        amount: Number(adjust.amount),
      };
    } else {
      payload.deduction = {
        category: adjust.category,
        label: adjust.label || adjust.category,
        amount: Number(adjust.amount),
      };
    }
    await runAction(selected.id, "adjust", payload);
    setAdjustOpen(false);
  }

  async function exportReport(fmt: "excel" | "pdf") {
    const blob = await fetchBlob(
      `/api/payroll/reports?year=${year}&month=${month}&type=register&format=${fmt}`
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payroll-register-${year}-${month}.${fmt === "excel" ? "xlsx" : "pdf"}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const totals = items.reduce(
    (acc, i) => {
      acc.gross += Number(i.grossSalary);
      acc.net += Number(i.netSalary);
      return acc;
    },
    { gross: 0, net: 0 }
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Payroll Processing</h1>
          <p className="text-sm text-muted-foreground">
            Auto-calculate from attendance & leaves, approve, and generate payslips
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/payroll/reports">
            <Button variant="secondary">
              <FileText className="mr-2 h-4 w-4" />
              Reports
            </Button>
          </Link>
          <Button variant="secondary" onClick={() => exportReport("excel")}>
            <Download className="mr-2 h-4 w-4" />
            Excel
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="grid gap-3 p-4 md:grid-cols-5">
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
          <div className="flex items-end">
            <Button variant="secondary" className="w-full" onClick={() => load()}>
              Load
            </Button>
          </div>
          <div className="flex items-end md:col-span-2">
            <Button className="w-full" onClick={() => generate()} loading={loading}>
              <Calculator className="mr-2 h-4 w-4" />
              Generate / Recalculate Drafts
            </Button>
          </div>
        </CardContent>
      </Card>

      {message ? <Alert variant="success">{message}</Alert> : null}
      {error ? <Alert variant="error">{error}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="p-5">
            <div className="text-sm text-muted-foreground">Employees in run</div>
            <div className="text-2xl font-semibold">{items.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="text-sm text-muted-foreground">Total gross</div>
            <div className="text-2xl font-semibold">₹{totals.gross.toLocaleString("en-IN")}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="text-sm text-muted-foreground">Total net payable</div>
            <div className="text-2xl font-semibold">₹{totals.net.toLocaleString("en-IN")}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            Payroll register — {month}/{year}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading && !items.length ? (
            <Spinner />
          ) : items.length === 0 ? (
            <EmptyState
              title="No payroll records"
              description="Configure salaries, then click Generate for this month."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Present / Paid leave / Absent</TableHead>
                    <TableHead>Payable days</TableHead>
                    <TableHead>Gross</TableHead>
                    <TableHead>Deductions</TableHead>
                    <TableHead>Net payout</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>
                        <button
                          type="button"
                          className="text-left font-medium text-primary hover:underline"
                          onClick={() => openDetail(p)}
                        >
                          {fullName(p.employee.firstName, p.employee.lastName)}
                        </button>
                        <div className="text-xs text-muted-foreground">
                          {p.employee.employeeCode}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {Number(p.presentDays)} / {Number(p.paidLeaveDays ?? 0)} /{" "}
                        {Number(p.absentDays)}
                      </TableCell>
                      <TableCell className="text-sm font-medium">
                        {Number(p.payableDays ?? 0).toLocaleString("en-IN", {
                          maximumFractionDigits: 2,
                        })}
                      </TableCell>
                      <TableCell>₹{Number(p.grossSalary).toLocaleString("en-IN")}</TableCell>
                      <TableCell>
                        ₹
                        {(Number(p.attendanceDeductions) + Number(p.otherDeductions)).toLocaleString(
                          "en-IN"
                        )}
                      </TableCell>
                      <TableCell className="font-semibold">
                        ₹{Number(p.netSalary).toLocaleString("en-IN")}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(p.status)}>
                          {formatStatusLabel(p.status)}
                        </Badge>
                        <div className="mt-1 text-xs text-muted-foreground">{p.paymentStatus}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {["DRAFT", "REVIEWED", "ON_HOLD"].includes(p.status) ? (
                            <Button size="sm" onClick={() => runAction(p.id, "approve")}>
                              Approve
                            </Button>
                          ) : null}
                          {p.status === "APPROVED" ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                runAction(p.id, "mark_paid", {
                                  paymentDate: new Date().toISOString().slice(0, 10),
                                })
                              }
                            >
                              Mark paid
                            </Button>
                          ) : null}
                          {["APPROVED", "LOCKED", "PAID", "REVIEWED"].includes(p.status) ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => downloadPayslip(p.id)}
                            >
                              Payslip
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Modal
        open={!!selected && !!detail}
        onClose={() => {
          setSelected(null);
          setDetail(null);
        }}
        title={
          selected
            ? `Payroll · ${fullName(selected.employee.firstName, selected.employee.lastName)}`
            : "Payroll"
        }
        size="xl"
      >
        {detail ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6 text-sm">
              <div>
                <div className="text-muted-foreground">Present / Paid leave / Absent</div>
                <div className="font-semibold">
                  {Number(detail.presentDays ?? 0)} / {Number(detail.paidLeaveDays ?? 0)} /{" "}
                  {Number(detail.absentDays ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Payable days</div>
                <div className="font-semibold">
                  {Number(detail.payableDays ?? 0).toLocaleString("en-IN", {
                    maximumFractionDigits: 2,
                  })}
                  <span className="ml-1 text-xs font-normal text-muted-foreground">
                    / {Number(detail.salaryDivisor ?? 30)}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Per day</div>
                <div className="font-semibold">
                  ₹{Number(detail.perDaySalary ?? 0).toLocaleString("en-IN")}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Gross</div>
                <div className="font-semibold">₹{Number(detail.grossSalary).toLocaleString("en-IN")}</div>
              </div>
              <div>
                <div className="text-muted-foreground">Attendance deductions</div>
                <div className="font-semibold">
                  ₹{Number(detail.attendanceDeductions).toLocaleString("en-IN")}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Net payout</div>
                <div className="font-semibold text-primary">
                  ₹{Number(detail.netSalary).toLocaleString("en-IN")}
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h4 className="mb-2 text-sm font-semibold">Earnings</h4>
                <ul className="space-y-1 text-sm">
                  {detail.earnings?.map((e: any) => (
                    <li key={e.id} className="flex justify-between border-b border-slate-100 py-1">
                      <span>
                        {e.label}
                        {e.isManual ? " *" : ""}
                      </span>
                      <span>₹{Number(e.amount).toLocaleString("en-IN")}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="mb-2 text-sm font-semibold">Deductions</h4>
                <ul className="space-y-1 text-sm">
                  {detail.deductions?.map((d: any) => (
                    <li key={d.id} className="flex justify-between border-b border-slate-100 py-1">
                      <span>
                        {d.label}
                        {d.isManual ? " *" : ""}
                      </span>
                      <span>₹{Number(d.amount).toLocaleString("en-IN")}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setAdjustOpen(true)}>
                Adjust
              </Button>
              <Button size="sm" variant="secondary" onClick={() => runAction(detail.id, "review")}>
                Mark reviewed
              </Button>
              <Button size="sm" onClick={() => runAction(detail.id, "approve")}>
                Approve
              </Button>
              <Button size="sm" variant="secondary" onClick={() => runAction(detail.id, "lock")}>
                Lock
              </Button>
              <Button size="sm" variant="soft" onClick={() => downloadPayslip(detail.id)}>
                Download payslip
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => runAction(detail.id, "hold", { remarks: "Held by HR" })}
              >
                Hold
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal open={adjustOpen} onClose={() => setAdjustOpen(false)} title="Adjust payroll">
        <form onSubmit={submitAdjust} className="space-y-3">
          <div>
            <Label>Type</Label>
            <Select
              value={adjust.type}
              onChange={(e) =>
                setAdjust({
                  ...adjust,
                  type: e.target.value,
                  category: e.target.value === "earning" ? "PERFORMANCE_BONUS" : "OTHER",
                })
              }
            >
              <option value="earning">Earning / Bonus</option>
              <option value="deduction">Deduction</option>
            </Select>
          </div>
          <div>
            <Label>Category</Label>
            <Select
              value={adjust.category}
              onChange={(e) => setAdjust({ ...adjust, category: e.target.value })}
            >
              {adjust.type === "earning" ? (
                <>
                  <option value="PERFORMANCE_BONUS">Performance Bonus</option>
                  <option value="ATTENDANCE_BONUS">Attendance Bonus</option>
                  <option value="INCENTIVE">Incentive</option>
                  <option value="OVERTIME">Overtime</option>
                  <option value="TRAVEL_ALLOWANCE">Travel Allowance</option>
                  <option value="REIMBURSEMENT">Reimbursement</option>
                  <option value="OTHER">Other</option>
                </>
              ) : (
                <>
                  <option value="OTHER">Other</option>
                  <option value="TDS">TDS</option>
                  <option value="PROVIDENT_FUND">PF</option>
                  <option value="ESI">ESI</option>
                  <option value="PROFESSIONAL_TAX">Professional Tax</option>
                  <option value="SALARY_ADVANCE">Advance Recovery</option>
                  <option value="LOAN_INSTALLMENT">Loan Installment</option>
                </>
              )}
            </Select>
          </div>
          <div>
            <Label>Label</Label>
            <Input
              required
              value={adjust.label}
              onChange={(e) => setAdjust({ ...adjust, label: e.target.value })}
            />
          </div>
          <div>
            <Label>Amount</Label>
            <Input
              required
              type="number"
              min="1"
              value={adjust.amount}
              onChange={(e) => setAdjust({ ...adjust, amount: e.target.value })}
            />
          </div>
          <div>
            <Label>Remarks (required)</Label>
            <Input
              required
              minLength={3}
              value={adjust.remarks}
              onChange={(e) => setAdjust({ ...adjust, remarks: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAdjustOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Apply adjustment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
