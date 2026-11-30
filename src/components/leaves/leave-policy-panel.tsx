"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Download, Eye, FileText, Upload } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type PolicyRules = {
  quarterlyAllocation: { CL: number; ML: number; SWL: number };
  annualAllocation: { CL: number; ML: number; SWL: number };
  shortLeave: {
    maxHours: number;
    monthlyShortLeaves: number;
    monthlyHalfDays: number;
    overHoursEqualsHalfDay: boolean;
  };
  lateArrival: {
    thresholdMinutes: number;
    monthlyRelaxation: number;
    convertToShortLeave: boolean;
  };
  casualLeaveNotice: {
    minWorkingDaysAdvance: number;
    overDaysThreshold: number;
    minWorkingDaysAdvanceIfOver: number;
    mode: "WARN" | "BLOCK";
  };
  sandwich: {
    enabled: boolean;
    countWeeklyOffs: boolean;
    countHolidays: boolean;
    flagForHrReview: boolean;
    consumeSandwichBalance: boolean;
  };
  wfh: { salaryPercent: number };
};

type Policy = {
  id: number;
  companyName: string;
  name: string;
  version: string;
  leaveYearKey: string;
  status: string;
  pdfPath?: string | null;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  notes?: string | null;
  rules?: { rules?: PolicyRules } | PolicyRules | null;
};

function unwrapRules(p: Policy): PolicyRules | null {
  if (!p.rules) return null;
  const nested = p.rules as { rules?: PolicyRules };
  if (nested && typeof nested === "object" && nested.rules && typeof nested.rules === "object") {
    return nested.rules;
  }
  // Direct rules object (active-only employee payload)
  if (
    typeof p.rules === "object" &&
    "quarterlyAllocation" in (p.rules as object)
  ) {
    return p.rules as PolicyRules;
  }
  return null;
}

export function LeavePolicyPanel({ isHr }: { isHr: boolean }) {
  const [items, setItems] = useState<Policy[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [rules, setRules] = useState<PolicyRules | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const detailRef = useRef<HTMLDivElement | null>(null);
  const initialSelectDone = useRef(false);

  const selectPolicy = useCallback((p: Policy, opts?: { scroll?: boolean; openPdf?: boolean }) => {
    setSelectedId(p.id);
    setRules(unwrapRules(p));
    setMessage(null);
    setError(null);
    if (opts?.scroll) {
      requestAnimationFrame(() => {
        detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    if (opts?.openPdf && p.pdfPath) {
      window.open(`/api/leaves/policy/${p.id}/pdf`, "_blank", "noopener,noreferrer");
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJson<{ items: Policy[] }>(
        isHr ? "/api/leaves/policy" : "/api/leaves/policy?active=1"
      );
      const list = data.items || [];
      setItems(list);
      // Keep current selection after refresh; only auto-pick on first load
      setSelectedId((current) => {
        const stillThere = list.find((p) => p.id === current);
        const preferred =
          stillThere ||
          list.find((p) => p.status === "ACTIVE") ||
          list[0] ||
          null;
        if (preferred) {
          setRules(unwrapRules(preferred));
          return preferred.id;
        }
        return null;
      });
      initialSelectDone.current = true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load policy");
    } finally {
      setLoading(false);
    }
  }, [isHr]);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = items.find((p) => p.id === selectedId) || null;

  async function activate() {
    if (!selected) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await fetchJson(`/api/leaves/policy/${selected.id}/activate`, {
        method: "POST",
        body: "{}",
      });
      setMessage(`Activated ${selected.name} (${selected.leaveYearKey}).`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Activate failed");
    } finally {
      setSaving(false);
    }
  }

  async function saveRules(e: FormEvent) {
    e.preventDefault();
    if (!selected || !rules) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await fetchJson(`/api/leaves/policy/${selected.id}/rules`, {
        method: "PUT",
        body: JSON.stringify({ rules }),
      });
      setMessage("Policy rules saved. Historical leave calculations are unchanged.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function uploadPdf(e: FormEvent) {
    e.preventDefault();
    if (!selected || !pdfFile) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const fd = new FormData();
      fd.append("file", pdfFile);
      const res = await fetch(`/api/leaves/policy/${selected.id}/pdf`, {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || json.success === false) {
        throw new ApiError(json.error || "Upload failed", res.status);
      }
      setPdfFile(null);
      setMessage("Policy PDF uploaded.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Upload failed");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner /> Loading company leave policy…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-slate-900">Company leave policy</h3>
        <p className="text-sm text-slate-500">
          Ekrocx Technologies · leave year April 1 – March 31. 2023–2024 is retained as a
          historical version; confirm rules before using the current leave year.
        </p>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {message ? <Alert variant="success">{message}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Policy versions</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Leave year</TableHead>
                <TableHead>Version</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Effective</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((p) => (
                <TableRow key={p.id} className={selectedId === p.id ? "bg-slate-50" : undefined}>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell>{p.leaveYearKey}</TableCell>
                  <TableCell>{p.version}</TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(p.status)}>
                      {formatStatusLabel(p.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-slate-500">
                    {p.effectiveFrom ? formatDate(p.effectiveFrom) : "—"}
                    {p.effectiveTo ? ` – ${formatDate(p.effectiveTo)}` : ""}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant={selectedId === p.id ? "primary" : "secondary"}
                        onClick={() => selectPolicy(p, { scroll: true })}
                      >
                        <Eye className="mr-1 h-3.5 w-3.5" />
                        View
                      </Button>
                      {p.pdfPath ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            window.open(
                              `/api/leaves/policy/${p.id}/pdf`,
                              "_blank",
                              "noopener,noreferrer"
                            )
                          }
                        >
                          PDF
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {selected ? (
        <div ref={detailRef} className="grid gap-4 scroll-mt-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between gap-2">
              <CardTitle className="text-sm">Policy document</CardTitle>
              <div className="flex flex-wrap gap-2">
                {selected.pdfPath ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        window.open(
                          `/api/leaves/policy/${selected.id}/pdf`,
                          "_blank",
                          "noopener,noreferrer"
                        )
                      }
                    >
                      <Eye className="mr-1 h-4 w-4" />
                      View PDF
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const a = document.createElement("a");
                        a.href = `/api/leaves/policy/${selected.id}/pdf`;
                        a.download = `${selected.leaveYearKey}-leave-policy.pdf`;
                        a.rel = "noopener";
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                      }}
                    >
                      <Download className="mr-1 h-4 w-4" />
                      Download
                    </Button>
                  </>
                ) : (
                  <span className="text-xs text-slate-500">No PDF uploaded</span>
                )}
                {isHr && selected.status !== "ACTIVE" ? (
                  <Button
                    type="button"
                    size="sm"
                    loading={saving}
                    onClick={() => void activate()}
                  >
                    Activate
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <FileText className="mt-0.5 h-5 w-5 text-primary" />
                <div>
                  <div className="font-medium text-slate-900">{selected.name}</div>
                  <div className="text-xs text-slate-500">
                    {selected.companyName} · {selected.leaveYearKey} · v{selected.version}
                  </div>
                  {selected.notes ? <p className="mt-2 text-slate-600">{selected.notes}</p> : null}
                </div>
              </div>

              {isHr ? (
                <form onSubmit={uploadPdf} className="space-y-2">
                  <Label>Upload revised policy PDF</Label>
                  <Input
                    type="file"
                    accept="application/pdf"
                    onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                  />
                  <Button type="submit" size="sm" disabled={!pdfFile} loading={saving}>
                    <Upload className="mr-1 h-4 w-4" />
                    Upload
                  </Button>
                </form>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Annual allocation (from policy)</CardTitle>
            </CardHeader>
            <CardContent>
              {rules ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Type</TableHead>
                      <TableHead>Per quarter</TableHead>
                      <TableHead>Per year</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell>Casual</TableCell>
                      <TableCell>{rules.quarterlyAllocation.CL}</TableCell>
                      <TableCell>{rules.annualAllocation.CL}</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell>Medical</TableCell>
                      <TableCell>{rules.quarterlyAllocation.ML}</TableCell>
                      <TableCell>{rules.annualAllocation.ML}</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell>Sandwich</TableCell>
                      <TableCell>{rules.quarterlyAllocation.SWL}</TableCell>
                      <TableCell>{rules.annualAllocation.SWL}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              ) : (
                <p className="text-sm text-slate-500">No rules loaded.</p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {isHr && selected && rules ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Configurable policy rules</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveRules} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <Label>Short leave max hours</Label>
                <Input
                  type="number"
                  min={1}
                  value={rules.shortLeave.maxHours}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      shortLeave: { ...rules.shortLeave, maxHours: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <Label>Monthly short leaves</Label>
                <Input
                  type="number"
                  min={0}
                  value={rules.shortLeave.monthlyShortLeaves}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      shortLeave: {
                        ...rules.shortLeave,
                        monthlyShortLeaves: Number(e.target.value),
                      },
                    })
                  }
                />
              </div>
              <div>
                <Label>Late threshold (minutes)</Label>
                <Input
                  type="number"
                  min={0}
                  value={rules.lateArrival.thresholdMinutes}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      lateArrival: {
                        ...rules.lateArrival,
                        thresholdMinutes: Number(e.target.value),
                      },
                    })
                  }
                />
              </div>
              <div>
                <Label>Late relaxations / month</Label>
                <Input
                  type="number"
                  min={0}
                  value={rules.lateArrival.monthlyRelaxation}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      lateArrival: {
                        ...rules.lateArrival,
                        monthlyRelaxation: Number(e.target.value),
                      },
                    })
                  }
                />
              </div>
              <div>
                <Label>CL notice (working days)</Label>
                <Input
                  type="number"
                  min={0}
                  value={rules.casualLeaveNotice.minWorkingDaysAdvance}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      casualLeaveNotice: {
                        ...rules.casualLeaveNotice,
                        minWorkingDaysAdvance: Number(e.target.value),
                      },
                    })
                  }
                />
              </div>
              <div>
                <Label>WFH salary %</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={rules.wfh.salaryPercent}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      wfh: { salaryPercent: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={rules.sandwich.enabled}
                    onChange={(e) =>
                      setRules({
                        ...rules,
                        sandwich: { ...rules.sandwich, enabled: e.target.checked },
                      })
                    }
                  />
                  Sandwich detection enabled
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={rules.sandwich.countWeeklyOffs}
                    onChange={(e) =>
                      setRules({
                        ...rules,
                        sandwich: { ...rules.sandwich, countWeeklyOffs: e.target.checked },
                      })
                    }
                  />
                  Count weekly offs in sandwich
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={rules.sandwich.consumeSandwichBalance}
                    onChange={(e) =>
                      setRules({
                        ...rules,
                        sandwich: {
                          ...rules.sandwich,
                          consumeSandwichBalance: e.target.checked,
                        },
                      })
                    }
                  />
                  Consume sandwich leave balance
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={rules.lateArrival.convertToShortLeave}
                    onChange={(e) =>
                      setRules({
                        ...rules,
                        lateArrival: {
                          ...rules.lateArrival,
                          convertToShortLeave: e.target.checked,
                        },
                      })
                    }
                  />
                  Late → short leave after relaxation
                </label>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <Button type="submit" loading={saving}>
                  Save rules
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
