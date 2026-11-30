"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, Plus, Search } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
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
import { PageLoader } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

type Category = { id: number; name: string; code: string };
type EmployeeOption = { id: number; firstName: string; lastName: string; employeeCode: string };
type AssetRow = {
  id: number;
  assetCode: string;
  name: string;
  brand?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  status: string;
  condition: string;
  warrantyExpiry?: string | null;
  category: Category;
  currentAssignment?: {
    assignedAt: string;
    employee: EmployeeOption;
  } | null;
};

type Stats = {
  total: number;
  available: number;
  assigned: number;
  damaged: number;
  maintenance: number;
  returned: number;
  retired: number;
  warrantyExpiring: Array<{ id: number; assetCode: string; name: string; warrantyExpiry: string }>;
};

const emptyForm = {
  categoryId: "",
  name: "",
  brand: "",
  model: "",
  cpuBrand: "",
  monitorBrand: "",
  serialNumber: "",
  condition: "Good",
  notes: "",
  systemName: "",
  processor: "",
  ramCapacity: "",
  storageType: "SSD",
  storageCapacity: "",
  ssdCapacity: "",
  hddCapacity: "",
  graphicsCard: "",
  operatingSystem: "",
  osVersion: "",
  architecture: "64-bit",
  hostname: "",
  macAddress: "",
  ipAddress: "",
  otherComponents: "",
};

export default function AssetsPage() {
  const [items, setItems] = useState<AssetRow[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignAsset, setAssignAsset] = useState<AssetRow | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [assignForm, setAssignForm] = useState({
    employeeId: "",
    assignedAt: dateInputValue(new Date()),
    expectedReturnAt: "",
    condition: "Good",
    accessories: "",
    remarks: "",
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState({ name: "", code: "" });

  const selectedCategory = categories.find((c) => String(c.id) === form.categoryId);
  const isComputer = ["DESKTOP", "LAPTOP", "TABLET", "MOBILE", "OTHER"].includes(
    (selectedCategory?.code || "").toUpperCase()
  );

  const load = useCallback(async (opts?: { refreshMeta?: boolean }) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ pageSize: "50" });
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      if (categoryId) params.set("categoryId", categoryId);
      const tasks: Promise<unknown>[] = [
        fetchJson<{ items: AssetRow[] }>(`/api/assets?${params}`, {
          cacheTtlMs: LIST_CACHE_TTL_MS,
        }),
      ];
      if (opts?.refreshMeta) {
        tasks.push(
          fetchJson<Stats>("/api/assets/stats", { cacheTtlMs: LIST_CACHE_TTL_MS })
        );
        tasks.push(
          fetchJson<{ items: Category[] }>("/api/assets/categories", {
            cacheTtlMs: REF_CACHE_TTL_MS,
          })
        );
      }
      const results = await Promise.all(tasks);
      const list = results[0] as { items: AssetRow[] };
      setItems(list.items || []);
      if (opts?.refreshMeta) {
        setStats(results[1] as Stats);
        setCategories(((results[2] as { items: Category[] })?.items) || []);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load assets");
    } finally {
      setLoading(false);
    }
  }, [q, status, categoryId]);

  useEffect(() => {
    let cancelled = false;
    const initial = !!(status === "" && categoryId === "" && q === "");
    const t = window.setTimeout(() => {
      if (cancelled) return;
      void load({ refreshMeta: initial });
    }, q ? 280 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [load, q, status, categoryId]);

  async function ensureEmployeesLoaded() {
    if (employees.length) return;
    try {
      const data = await fetchJson<{ items?: EmployeeOption[]; employees?: EmployeeOption[] }>(
        "/api/employees?lite=1&pageSize=200&status=ACTIVE",
        { cacheTtlMs: REF_CACHE_TTL_MS }
      );
      setEmployees(data.items || data.employees || []);
    } catch {
      /* optional */
    }
  }

  async function createAsset(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      await fetchJson("/api/assets", {
        method: "POST",
        body: JSON.stringify({
          categoryId: Number(form.categoryId),
          name: form.name,
          brand: form.brand || null,
          model: form.model || null,
          cpuBrand: form.cpuBrand || null,
          monitorBrand: form.monitorBrand || null,
          serialNumber: form.serialNumber || null,
          condition: form.condition,
          notes: form.notes || null,
          systemConfiguration: isComputer
            ? {
                systemName: form.systemName || null,
                cpuBrand: form.cpuBrand || null,
                monitorBrand: form.monitorBrand || null,
                processor: form.processor || null,
                ramCapacity: form.ramCapacity || null,
                storageType: form.storageType || null,
                ssdCapacity: form.ssdCapacity || null,
                hddCapacity: form.hddCapacity || null,
                graphicsCard: form.graphicsCard || null,
                operatingSystem: form.operatingSystem || null,
                architecture: form.architecture || null,
                otherComponents: form.otherComponents || null,
              }
            : null,
        }),
      });
      setCreateOpen(false);
      setForm(emptyForm);
      await load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to create asset");
    } finally {
      setSaving(false);
    }
  }

  async function assignAssetSubmit(e: FormEvent) {
    e.preventDefault();
    if (!assignAsset) return;
    setSaving(true);
    setFormError(null);
    try {
      await fetchJson(`/api/assets/${assignAsset.id}/assign`, {
        method: "POST",
        body: JSON.stringify({
          employeeId: Number(assignForm.employeeId),
          assignedAt: assignForm.assignedAt
            ? `${assignForm.assignedAt}T09:00:00`
            : undefined,
          expectedReturnAt: assignForm.expectedReturnAt || null,
          condition: assignForm.condition,
          accessories: assignForm.accessories || null,
          remarks: assignForm.remarks || null,
        }),
      });
      setAssignOpen(false);
      setAssignAsset(null);
      await load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to assign asset");
    } finally {
      setSaving(false);
    }
  }

  async function addCategory() {
    if (!newCategory.name || !newCategory.code) return;
    setSaving(true);
    try {
      await fetchJson("/api/assets/categories", {
        method: "POST",
        body: JSON.stringify({
          name: newCategory.name,
          code: newCategory.code.toUpperCase().replace(/\s+/g, "_"),
        }),
      });
      setNewCategory({ name: "", code: "" });
      const cats = await fetchJson<{ items: Category[] }>("/api/assets/categories");
      setCategories(cats.items || []);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to add category");
    } finally {
      setSaving(false);
    }
  }

  const selectedEmployee = employees.find((e) => String(e.id) === assignForm.employeeId);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">IT Assets</h2>
          <p className="text-sm text-slate-500">
            Manage company equipment, assignments, and system configurations.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/api/assets/export?format=csv">
            <Button variant="secondary">
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          </a>
          <Button
            onClick={() => {
              setForm(emptyForm);
              setFormError(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add asset
          </Button>
        </div>
      </div>

      {stats ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {[
            ["Total", stats.total],
            ["Available", stats.available],
            ["Assigned", stats.assigned],
            ["Damaged", stats.damaged],
            ["Maintenance", stats.maintenance],
            ["Returned", stats.returned],
            ["Retired", stats.retired],
          ].map(([label, value]) => (
            <Card key={String(label)}>
              <CardContent className="p-4">
                <div className="text-xs text-slate-500">{label}</div>
                <div className="mt-1 text-xl font-semibold">{value}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      {stats?.warrantyExpiring?.length ? (
        <Alert variant="warning" title="Warranty expiring within 30 days">
          {stats.warrantyExpiring
            .map((a) => `${a.assetCode} (${formatDate(a.warrantyExpiry)})`)
            .join(" · ")}
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <CardTitle className="sr-only">Filters</CardTitle>
          <div className="grid flex-1 gap-3 sm:grid-cols-3">
            <div>
              <Label>Search</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  className="pl-9"
                  placeholder="Asset ID, name, serial..."
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label>Status</Label>
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All</option>
                {[
                  "AVAILABLE",
                  "ASSIGNED",
                  "UNDER_MAINTENANCE",
                  "DAMAGED",
                  "LOST",
                  "RETURNED",
                  "RETIRED",
                ].map((s) => (
                  <option key={s} value={s}>
                    {formatStatusLabel(s)}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Category</Label>
              <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">All</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <Button variant="secondary" onClick={() => void load({ refreshMeta: true })}>
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {error ? <Alert variant="error">{error}</Alert> : null}
          {loading ? (
            <PageLoader />
          ) : items.length === 0 ? (
            <EmptyState title="No assets found" description="Add your first IT asset to get started." />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Asset ID</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Assigned to</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((asset) => (
                    <TableRow key={asset.id}>
                      <TableCell className="font-medium">{asset.assetCode}</TableCell>
                      <TableCell>
                        <div>{asset.name}</div>
                        <div className="text-xs text-slate-500">
                          {[asset.brand, asset.model].filter(Boolean).join(" / ") || "—"}
                        </div>
                      </TableCell>
                      <TableCell>{asset.category.name}</TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(asset.status)}>
                          {formatStatusLabel(asset.status)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {asset.currentAssignment ? (
                          <div>
                            <div className="text-sm">
                              {fullName(
                                asset.currentAssignment.employee.firstName,
                                asset.currentAssignment.employee.lastName
                              )}
                            </div>
                            <div className="text-xs text-slate-500">
                              {asset.currentAssignment.employee.employeeCode}
                            </div>
                          </div>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="space-x-2 whitespace-nowrap">
                        <Link href={`/assets/${asset.id}`}>
                          <Button size="sm" variant="secondary">
                            View
                          </Button>
                        </Link>
                        {asset.status === "AVAILABLE" ? (
                          <Button
                            size="sm"
                            onClick={() => {
                              setAssignAsset(asset);
                              setAssignForm({
                                employeeId: "",
                                assignedAt: dateInputValue(new Date()),
                                expectedReturnAt: "",
                                condition: asset.condition || "Good",
                                accessories: "",
                                remarks: "",
                              });
                              setFormError(null);
                              setAssignOpen(true);
                              void ensureEmployeesLoaded();
                            }}
                          >
                            Assign
                          </Button>
                        ) : null}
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
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add IT asset"
        description="A unique Asset ID (AST-XXXX) is generated automatically."
        size="xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button loading={saving} form="create-asset-form">
              Save asset
            </Button>
          </>
        }
      >
        <form id="create-asset-form" className="space-y-3" onSubmit={createAsset}>
          {formError ? <Alert variant="error">{formError}</Alert> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Category</Label>
              <Select
                required
                value={form.categoryId}
                onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              >
                <option value="">Select category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Asset name</Label>
              <Input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <Label>Brand</Label>
              <Input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
            </div>
            <div>
              <Label>Model</Label>
              <Input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
            </div>
            <div>
              <Label>CPU Brand</Label>
              <Input
                value={form.cpuBrand}
                onChange={(e) => setForm({ ...form, cpuBrand: e.target.value })}
                placeholder="e.g. Intel, AMD"
              />
            </div>
            <div>
              <Label>Monitor Brand</Label>
              <Input
                value={form.monitorBrand}
                onChange={(e) => setForm({ ...form, monitorBrand: e.target.value })}
                placeholder="e.g. Dell, LG, Samsung"
              />
            </div>
            <div>
              <Label>Serial number</Label>
              <Input
                value={form.serialNumber}
                onChange={(e) => setForm({ ...form, serialNumber: e.target.value })}
              />
            </div>
            <div>
              <Label>Condition</Label>
              <Select
                value={form.condition}
                onChange={(e) => setForm({ ...form, condition: e.target.value })}
              >
                {["New", "Good", "Fair", "Poor", "Damaged"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          {isComputer ? (
            <div className="rounded-xl border border-slate-200 p-3">
              <h4 className="mb-2 text-sm font-semibold">System configuration</h4>
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["systemName", "System name"],
                    ["processor", "Processor / CPU"],
                    ["ramCapacity", "RAM capacity"],
                    ["ssdCapacity", "SSD Size"],
                    ["hddCapacity", "HDD capacity"],
                    ["graphicsCard", "Graphics card"],
                    ["operatingSystem", "Operating system"],
                    ["otherComponents", "Other components"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <Label>{label}</Label>
                    <Input
                      value={form[key]}
                      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                    />
                  </div>
                ))}
                <div>
                  <Label>Storage type</Label>
                  <Select
                    value={form.storageType}
                    onChange={(e) => setForm({ ...form, storageType: e.target.value })}
                  >
                    {["SSD", "HDD", "NVMe", "Hybrid", "Other"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label>Architecture</Label>
                  <Select
                    value={form.architecture}
                    onChange={(e) => setForm({ ...form, architecture: e.target.value })}
                  >
                    {["64-bit", "ARM", "32-bit", "Other"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </Select>
                </div>
              </div>
            </div>
          ) : null}

          <div className="rounded-xl border border-dashed border-slate-300 p-3">
            <h4 className="mb-2 text-sm font-semibold">Add custom category (Super Admin)</h4>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                placeholder="Name"
                value={newCategory.name}
                onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })}
              />
              <Input
                placeholder="CODE"
                value={newCategory.code}
                onChange={(e) => setNewCategory({ ...newCategory, code: e.target.value })}
              />
              <Button type="button" variant="secondary" loading={saving} onClick={() => void addCategory()}>
                Add category
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      <Modal
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        title="Assign asset"
        description={
          assignAsset
            ? `${assignAsset.assetCode} · ${assignAsset.name}`
            : "Select employee and save assignment"
        }
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button loading={saving} form="assign-asset-form">
              Save assignment
            </Button>
          </>
        }
      >
        <form id="assign-asset-form" className="space-y-3" onSubmit={assignAssetSubmit}>
          {formError ? <Alert variant="error">{formError}</Alert> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label>Select employee</Label>
              <Select
                required
                value={assignForm.employeeId}
                onChange={(e) => setAssignForm({ ...assignForm, employeeId: e.target.value })}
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
              <Label>Employee ID</Label>
              <Input readOnly value={selectedEmployee?.employeeCode || ""} />
            </div>
            <div>
              <Label>Asset ID</Label>
              <Input readOnly value={assignAsset?.assetCode || ""} />
            </div>
            <div>
              <Label>Assignment date</Label>
              <Input
                type="date"
                required
                value={assignForm.assignedAt}
                onChange={(e) => setAssignForm({ ...assignForm, assignedAt: e.target.value })}
              />
            </div>
            <div>
              <Label>Expected return (optional)</Label>
              <Input
                type="date"
                value={assignForm.expectedReturnAt}
                onChange={(e) =>
                  setAssignForm({ ...assignForm, expectedReturnAt: e.target.value })
                }
              />
            </div>
            <div>
              <Label>Asset condition</Label>
              <Select
                value={assignForm.condition}
                onChange={(e) => setAssignForm({ ...assignForm, condition: e.target.value })}
              >
                {["New", "Good", "Fair", "Poor", "Damaged"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Accessories included</Label>
              <Input
                value={assignForm.accessories}
                onChange={(e) => setAssignForm({ ...assignForm, accessories: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Remarks</Label>
            <Textarea
              value={assignForm.remarks}
              onChange={(e) => setAssignForm({ ...assignForm, remarks: e.target.value })}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
