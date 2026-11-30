"use client";

import { FormEvent, useEffect, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { formatDate, fullName } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type SalaryRow = {
  id: number;
  basicSalary: string | number;
  hra: string | number;
  otherAllowances: string | number;
  grossSalary: string | number;
  effectiveFrom: string;
  status: string;
  paymentMethod: string;
  bankAccountNo?: string | null;
  bankName?: string | null;
  bankIfsc?: string | null;
  bankAccountName?: string | null;
  notes?: string | null;
  employee: {
    id: number;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department?: { name: string } | null;
    designation?: { name: string } | null;
  };
};

export default function SalariesPage() {
  const [items, setItems] = useState<SalaryRow[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    employeeId: "",
    basicSalary: "",
    hra: "0",
    otherAllowances: "0",
    effectiveFrom: new Date().toISOString().slice(0, 10),
    paymentMethod: "BANK_TRANSFER",
    bankName: "",
    bankAccountNo: "",
    bankIfsc: "",
    bankAccountName: "",
    revisionReason: "Initial salary configuration",
  });

  const [editing, setEditing] = useState<SalaryRow | null>(null);
  const [editForm, setEditForm] = useState({
    basicSalary: "",
    hra: "0",
    otherAllowances: "0",
    status: "ACTIVE",
    paymentMethod: "BANK_TRANSFER",
    bankName: "",
    bankAccountNo: "",
    bankIfsc: "",
    bankAccountName: "",
    notes: "",
  });
  const [saving, setSaving] = useState(false);

  function openEdit(s: SalaryRow) {
    setError(null);
    setEditForm({
      basicSalary: String(Number(s.basicSalary)),
      hra: String(Number(s.hra)),
      otherAllowances: String(Number(s.otherAllowances)),
      status: s.status === "ACTIVE" ? "ACTIVE" : "ON_HOLD",
      paymentMethod: s.paymentMethod || "BANK_TRANSFER",
      bankName: s.bankName || "",
      bankAccountNo: s.bankAccountNo || "",
      bankIfsc: s.bankIfsc || "",
      bankAccountName: s.bankAccountName || "",
      notes: s.notes || "",
    });
    setEditing(s);
  }

  async function onEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    setSaving(true);
    try {
      await fetchJson(`/api/salaries/${editing.id}`, {
        method: "PUT",
        body: JSON.stringify({
          basicSalary: Number(editForm.basicSalary),
          hra: Number(editForm.hra || 0),
          otherAllowances: Number(editForm.otherAllowances || 0),
          status: editForm.status,
          paymentMethod: editForm.paymentMethod,
          bankName: editForm.bankName || null,
          bankAccountNo: editForm.bankAccountNo || null,
          bankIfsc: editForm.bankIfsc || null,
          bankAccountName: editForm.bankAccountName || null,
          notes: editForm.notes || null,
        }),
      });
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Update failed");
    } finally {
      setSaving(false);
    }
  }

  const editGross =
    Number(editForm.basicSalary || 0) + Number(editForm.hra || 0) + Number(editForm.otherAllowances || 0);

  async function load() {
    setLoading(true);
    try {
      const [salaries, empData] = await Promise.all([
        fetchJson<SalaryRow[]>("/api/salaries", { cacheTtlMs: LIST_CACHE_TTL_MS }),
        fetchJson<{ items: any[] }>("/api/employees?lite=1&pageSize=100", {
          cacheTtlMs: REF_CACHE_TTL_MS,
        }),
      ]);
      setItems(salaries);
      setEmployees(empData.items || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await fetchJson("/api/salaries", {
        method: "POST",
        body: JSON.stringify({
          employeeId: Number(form.employeeId),
          basicSalary: Number(form.basicSalary),
          hra: Number(form.hra || 0),
          otherAllowances: Number(form.otherAllowances || 0),
          effectiveFrom: form.effectiveFrom,
          paymentMethod: form.paymentMethod,
          bankName: form.bankName || null,
          bankAccountNo: form.bankAccountNo || null,
          bankIfsc: form.bankIfsc || null,
          bankAccountName: form.bankAccountName || null,
          revisionReason: form.revisionReason,
        }),
      });
      setOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Save failed");
    }
  }

  const grossPreview =
    Number(form.basicSalary || 0) + Number(form.hra || 0) + Number(form.otherAllowances || 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Employee Salaries</h1>
          <p className="text-sm text-muted-foreground">
            Configure basic, HRA, allowances, and bank payment details
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="mr-2 h-4 w-4" />
          Configure Salary
        </Button>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Salary configurations</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Spinner />
          ) : items.length === 0 ? (
            <EmptyState title="No salaries configured" description="Add salary details for employees." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Dept / Designation</TableHead>
                  <TableHead>Basic</TableHead>
                  <TableHead>Gross</TableHead>
                  <TableHead>Effective</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <div className="font-medium">
                        {fullName(s.employee.firstName, s.employee.lastName)}
                      </div>
                      <div className="text-xs text-muted-foreground">{s.employee.employeeCode}</div>
                    </TableCell>
                    <TableCell>
                      {s.employee.department?.name || "—"}
                      <div className="text-xs text-muted-foreground">
                        {s.employee.designation?.name || "—"}
                      </div>
                    </TableCell>
                    <TableCell>₹{Number(s.basicSalary).toLocaleString("en-IN")}</TableCell>
                    <TableCell className="font-medium">
                      ₹{Number(s.grossSalary).toLocaleString("en-IN")}
                    </TableCell>
                    <TableCell>{formatDate(s.effectiveFrom)}</TableCell>
                    <TableCell>
                      <Badge variant={s.status === "ACTIVE" ? "success" : "warning"}>
                        {s.status.replaceAll("_", " ")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button type="button" size="sm" variant="secondary" onClick={() => openEdit(s)}>
                        <Pencil className="mr-1 h-3.5 w-3.5" />
                        Edit
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <AdvancesLoansSection employees={employees} />

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing ? `Edit salary — ${fullName(editing.employee.firstName, editing.employee.lastName)}` : "Edit salary"}
        size="lg"
      >
        <form onSubmit={onEditSubmit} className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Basic salary</Label>
            <Input required type="number" min="1" value={editForm.basicSalary}
              onChange={(e) => setEditForm({ ...editForm, basicSalary: e.target.value })} />
          </div>
          <div>
            <Label>HRA</Label>
            <Input type="number" min="0" value={editForm.hra}
              onChange={(e) => setEditForm({ ...editForm, hra: e.target.value })} />
          </div>
          <div>
            <Label>Other allowances</Label>
            <Input type="number" min="0" value={editForm.otherAllowances}
              onChange={(e) => setEditForm({ ...editForm, otherAllowances: e.target.value })} />
          </div>
          <div>
            <Label>Gross (auto)</Label>
            <Input readOnly value={editGross} />
          </div>
          <div>
            <Label>Status</Label>
            <Select value={editForm.status}
              onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}>
              <option value="ACTIVE">Active</option>
              <option value="ON_HOLD">On hold</option>
            </Select>
          </div>
          <div>
            <Label>Payment method</Label>
            <Select value={editForm.paymentMethod}
              onChange={(e) => setEditForm({ ...editForm, paymentMethod: e.target.value })}>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CHEQUE">Cheque</option>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
            </Select>
          </div>
          <div>
            <Label>Bank name</Label>
            <Input value={editForm.bankName}
              onChange={(e) => setEditForm({ ...editForm, bankName: e.target.value })} />
          </div>
          <div>
            <Label>Account number</Label>
            <Input value={editForm.bankAccountNo}
              onChange={(e) => setEditForm({ ...editForm, bankAccountNo: e.target.value })} />
          </div>
          <div>
            <Label>IFSC</Label>
            <Input value={editForm.bankIfsc}
              onChange={(e) => setEditForm({ ...editForm, bankIfsc: e.target.value })} />
          </div>
          <div>
            <Label>Account name</Label>
            <Input value={editForm.bankAccountName}
              onChange={(e) => setEditForm({ ...editForm, bankAccountName: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <Label>Notes</Label>
            <Input value={editForm.notes}
              onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={open} onClose={() => setOpen(false)} title="Configure employee salary" size="lg">
        <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label>Employee</Label>
            <Select
              required
              value={form.employeeId}
              onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
            >
              <option value="">Select employee</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.employeeCode} — {fullName(e.firstName, e.lastName)}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Basic salary</Label>
            <Input
              required
              type="number"
              min="1"
              value={form.basicSalary}
              onChange={(e) => setForm({ ...form, basicSalary: e.target.value })}
            />
          </div>
          <div>
            <Label>HRA</Label>
            <Input
              type="number"
              min="0"
              value={form.hra}
              onChange={(e) => setForm({ ...form, hra: e.target.value })}
            />
          </div>
          <div>
            <Label>Other allowances</Label>
            <Input
              type="number"
              min="0"
              value={form.otherAllowances}
              onChange={(e) => setForm({ ...form, otherAllowances: e.target.value })}
            />
          </div>
          <div>
            <Label>Gross (auto)</Label>
            <Input readOnly value={grossPreview} />
          </div>
          <div>
            <Label>Effective from</Label>
            <Input
              type="date"
              required
              value={form.effectiveFrom}
              onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })}
            />
          </div>
          <div>
            <Label>Payment method</Label>
            <Select
              value={form.paymentMethod}
              onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
            >
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CHEQUE">Cheque</option>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
            </Select>
          </div>
          <div>
            <Label>Bank name</Label>
            <Input value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
          </div>
          <div>
            <Label>Account number</Label>
            <Input
              value={form.bankAccountNo}
              onChange={(e) => setForm({ ...form, bankAccountNo: e.target.value })}
            />
          </div>
          <div>
            <Label>IFSC</Label>
            <Input value={form.bankIfsc} onChange={(e) => setForm({ ...form, bankIfsc: e.target.value })} />
          </div>
          <div>
            <Label>Account name</Label>
            <Input
              value={form.bankAccountName}
              onChange={(e) => setForm({ ...form, bankAccountName: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
            <Label>Revision reason</Label>
            <Input
              value={form.revisionReason}
              onChange={(e) => setForm({ ...form, revisionReason: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save salary</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function AdvancesLoansSection({ employees }: { employees: any[] }) {
  const [advances, setAdvances] = useState<any[]>([]);
  const [loans, setLoans] = useState<any[]>([]);
  const [advForm, setAdvForm] = useState({
    employeeId: "",
    amount: "",
    recoveryPerMonth: "",
    reason: "",
    advanceDate: new Date().toISOString().slice(0, 10),
  });
  const [loanForm, setLoanForm] = useState({
    employeeId: "",
    principalAmount: "",
    installmentAmount: "",
    startDate: new Date().toISOString().slice(0, 10),
    reason: "",
  });
  const [msg, setMsg] = useState<string | null>(null);

  async function reload() {
    const [a, l] = await Promise.all([
      fetchJson<any[]>("/api/salary-advances", { cacheTtlMs: LIST_CACHE_TTL_MS }),
      fetchJson<any[]>("/api/employee-loans", { cacheTtlMs: LIST_CACHE_TTL_MS }),
    ]);
    setAdvances(a);
    setLoans(l);
  }

  useEffect(() => {
    void reload().catch(() => undefined);
  }, []);

  async function addAdvance(e: FormEvent) {
    e.preventDefault();
    await fetchJson("/api/salary-advances", {
      method: "POST",
      body: JSON.stringify({
        employeeId: Number(advForm.employeeId),
        amount: Number(advForm.amount),
        recoveryPerMonth: Number(advForm.recoveryPerMonth),
        reason: advForm.reason,
        advanceDate: advForm.advanceDate,
      }),
    });
    setMsg("Salary advance saved");
    setAdvForm({
      employeeId: "",
      amount: "",
      recoveryPerMonth: "",
      reason: "",
      advanceDate: new Date().toISOString().slice(0, 10),
    });
    await reload();
  }

  async function addLoan(e: FormEvent) {
    e.preventDefault();
    await fetchJson("/api/employee-loans", {
      method: "POST",
      body: JSON.stringify({
        employeeId: Number(loanForm.employeeId),
        principalAmount: Number(loanForm.principalAmount),
        installmentAmount: Number(loanForm.installmentAmount),
        startDate: loanForm.startDate,
        reason: loanForm.reason,
      }),
    });
    setMsg("Employee loan saved");
    setLoanForm({
      employeeId: "",
      principalAmount: "",
      installmentAmount: "",
      startDate: new Date().toISOString().slice(0, 10),
      reason: "",
    });
    await reload();
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {msg ? <Alert variant="success" className="lg:col-span-2">{msg}</Alert> : null}
      <Card>
        <CardHeader>
          <CardTitle>Salary advances</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={addAdvance} className="grid gap-2">
            <Select
              required
              value={advForm.employeeId}
              onChange={(e) => setAdvForm({ ...advForm, employeeId: e.target.value })}
            >
              <option value="">Employee</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.employeeCode} — {fullName(e.firstName, e.lastName)}
                </option>
              ))}
            </Select>
            <div className="grid grid-cols-2 gap-2">
              <Input
                required
                type="number"
                placeholder="Amount"
                value={advForm.amount}
                onChange={(e) => setAdvForm({ ...advForm, amount: e.target.value })}
              />
              <Input
                required
                type="number"
                placeholder="Recovery / month"
                value={advForm.recoveryPerMonth}
                onChange={(e) => setAdvForm({ ...advForm, recoveryPerMonth: e.target.value })}
              />
            </div>
            <Input
              required
              placeholder="Reason"
              value={advForm.reason}
              onChange={(e) => setAdvForm({ ...advForm, reason: e.target.value })}
            />
            <Button type="submit" size="sm">
              Add advance
            </Button>
          </form>
          <ul className="space-y-1 text-sm">
            {advances.slice(0, 5).map((a) => (
              <li key={a.id} className="flex justify-between border-b border-slate-100 py-1">
                <span>
                  {a.employee?.employeeCode} · ₹{Number(a.remainingAmount).toLocaleString("en-IN")} left
                </span>
                <Badge>{a.status}</Badge>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Employee loans</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={addLoan} className="grid gap-2">
            <Select
              required
              value={loanForm.employeeId}
              onChange={(e) => setLoanForm({ ...loanForm, employeeId: e.target.value })}
            >
              <option value="">Employee</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.employeeCode} — {fullName(e.firstName, e.lastName)}
                </option>
              ))}
            </Select>
            <div className="grid grid-cols-2 gap-2">
              <Input
                required
                type="number"
                placeholder="Principal"
                value={loanForm.principalAmount}
                onChange={(e) => setLoanForm({ ...loanForm, principalAmount: e.target.value })}
              />
              <Input
                required
                type="number"
                placeholder="Installment"
                value={loanForm.installmentAmount}
                onChange={(e) => setLoanForm({ ...loanForm, installmentAmount: e.target.value })}
              />
            </div>
            <Input
              placeholder="Reason"
              value={loanForm.reason}
              onChange={(e) => setLoanForm({ ...loanForm, reason: e.target.value })}
            />
            <Button type="submit" size="sm">
              Add loan
            </Button>
          </form>
          <ul className="space-y-1 text-sm">
            {loans.slice(0, 5).map((l) => (
              <li key={l.id} className="flex justify-between border-b border-slate-100 py-1">
                <span>
                  {l.employee?.employeeCode} · ₹{Number(l.remainingAmount).toLocaleString("en-IN")} left
                </span>
                <Badge>{l.status}</Badge>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
