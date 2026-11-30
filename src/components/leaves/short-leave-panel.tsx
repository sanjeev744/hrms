"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { dateInputValue, formatDate, fullName } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

type ShortLeave = {
  id: number;
  date: string;
  startTime?: string | null;
  endTime?: string | null;
  durationMinutes: number;
  reason: string;
  status: string;
  source?: string;
  employee?: { firstName: string; lastName: string; employeeCode: string };
};

export function ShortLeavePanel({ isHr }: { isHr: boolean }) {
  const [items, setItems] = useState<ShortLeave[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    date: dateInputValue(new Date()),
    startTime: "10:00",
    endTime: "11:00",
    reason: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJson<{ items: ShortLeave[] }>("/api/leaves/short?pageSize=50");
      setItems(data.items || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load short leaves");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function apply(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      await fetchJson("/api/leaves/short", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setOpen(false);
      setForm((f) => ({ ...f, reason: "" }));
      await load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to apply");
    } finally {
      setSaving(false);
    }
  }

  async function review(id: number, action: "approve" | "reject") {
    setSaving(true);
    try {
      await fetchJson(`/api/leaves/short/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Action failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold">Short leave</h3>
          <p className="text-sm text-slate-500">
            Max 2 hours. Over 2 hours counts as half day. Monthly allowance: 2 short leaves or 1
            half day.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>Apply short leave</Button>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Short leave records</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center gap-2 p-5 text-sm text-muted-foreground">
              <Spinner /> Loading…
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {isHr ? <TableHead>Employee</TableHead> : null}
                  <TableHead>Date</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Minutes</TableHead>
                  <TableHead>Source</TableHead>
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
                          ? `${row.employee.employeeCode} · ${fullName(
                              row.employee.firstName,
                              row.employee.lastName
                            )}`
                          : "—"}
                      </TableCell>
                    ) : null}
                    <TableCell>{formatDate(row.date)}</TableCell>
                    <TableCell className="text-xs">
                      {row.startTime || "—"} – {row.endTime || "—"}
                    </TableCell>
                    <TableCell>{row.durationMinutes}</TableCell>
                    <TableCell>{row.source || "MANUAL"}</TableCell>
                    <TableCell>
                      <Badge variant={statusBadgeVariant(row.status)}>
                        {formatStatusLabel(row.status)}
                      </Badge>
                    </TableCell>
                    {isHr ? (
                      <TableCell className="text-right">
                        {row.status === "PENDING" ? (
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={saving}
                              onClick={() => void review(row.id, "approve")}
                            >
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              loading={saving}
                              onClick={() => void review(row.id, "reject")}
                            >
                              Reject
                            </Button>
                          </div>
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

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Apply short leave"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button form="short-leave-form" type="submit" loading={saving}>
              Submit
            </Button>
          </>
        }
      >
        <form id="short-leave-form" onSubmit={apply} className="space-y-3">
          {formError ? <Alert variant="error">{formError}</Alert> : null}
          <div>
            <Label>Date</Label>
            <Input
              type="date"
              required
              value={form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Start time</Label>
              <Input
                type="time"
                required
                value={form.startTime}
                onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))}
              />
            </div>
            <div>
              <Label>End time</Label>
              <Input
                type="time"
                required
                value={form.endTime}
                onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))}
              />
            </div>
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
    </div>
  );
}
