"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Cpu, Download, FileText, KeyRound, Pencil, RefreshCw } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { useSession } from "@/hooks/use-session";
import { formatDate, fullName } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { PageLoader } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

type ConfigChange = {
  field: string;
  label: string;
  oldValue: string | null;
  newValue: string | null;
};

type ConfigUpgrade = {
  id: number;
  upgradeDate: string;
  remarks?: string | null;
  changes: ConfigChange[] | unknown;
  createdAt: string;
  updatedBy?: {
    email?: string;
    employee?: { firstName?: string; lastName?: string; employeeCode?: string } | null;
  } | null;
};

type AssetDetail = {
  id: number;
  assetCode: string;
  name: string;
  brand?: string | null;
  model?: string | null;
  cpuBrand?: string | null;
  monitorBrand?: string | null;
  serialNumber?: string | null;
  status: string;
  condition: string;
  notes?: string | null;
  category: { id: number; name: string; code: string };
  systemConfiguration?: Record<string, string | null> | null;
  configurationUpgrades?: ConfigUpgrade[];
  currentAssignment?: {
    id: number;
    assignedAt: string;
    expectedReturnAt?: string | null;
    conditionAtAssign: string;
    accessories?: string | null;
    remarks?: string | null;
    handoverPdfPath?: string | null;
    employee: {
      id: number;
      employeeCode: string;
      firstName: string;
      lastName: string;
      department?: { name: string } | null;
    };
  } | null;
  assignmentHistory: Array<{
    id: number;
    action: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    notes?: string | null;
    createdAt: string;
    employeeId?: number | null;
  }>;
  documents: Array<{ id: number; title: string; fileName: string; filePath: string; createdAt: string }>;
  credentialRefs: Array<{
    id: number;
    username?: string | null;
    vaultId: string;
    credentialType: string;
    lastUpdatedAt: string;
  }>;
  assignments?: Array<{
    id: number;
    status: string;
    assignedAt: string;
    returnedAt?: string | null;
    employee: { employeeCode: string; firstName: string; lastName: string };
  }>;
};

type EmployeeOption = { id: number; firstName: string; lastName: string; employeeCode: string };
type CategoryOption = { id: number; name: string; code: string };

type DetailsForm = {
  categoryId: string;
  name: string;
  brand: string;
  model: string;
  cpuBrand: string;
  monitorBrand: string;
  serialNumber: string;
  condition: string;
  status: string;
  notes: string;
};

type ConfigForm = {
  systemName: string;
  cpuBrand: string;
  monitorBrand: string;
  processor: string;
  ramCapacity: string;
  storageType: string;
  storageCapacity: string;
  ssdCapacity: string;
  hddCapacity: string;
  graphicsCard: string;
  operatingSystem: string;
  osVersion: string;
  architecture: string;
  hostname: string;
  macAddress: string;
  ipAddress: string;
  otherComponents: string;
  notes: string;
  upgradeDate: string;
  remarks: string;
};

const emptyConfigForm = (): ConfigForm => ({
  systemName: "",
  cpuBrand: "",
  monitorBrand: "",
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
  notes: "",
  upgradeDate: new Date().toISOString().slice(0, 10),
  remarks: "",
});

function configFormFromAsset(
  cfg?: Record<string, string | null> | null,
  assetBrands?: { cpuBrand?: string | null; monitorBrand?: string | null }
): ConfigForm {
  return {
    ...emptyConfigForm(),
    systemName: cfg?.systemName || "",
    cpuBrand: cfg?.cpuBrand || assetBrands?.cpuBrand || "",
    monitorBrand: cfg?.monitorBrand || assetBrands?.monitorBrand || "",
    processor: cfg?.processor || "",
    ramCapacity: cfg?.ramCapacity || "",
    storageType: cfg?.storageType || "SSD",
    storageCapacity: cfg?.storageCapacity || "",
    ssdCapacity: cfg?.ssdCapacity || "",
    hddCapacity: cfg?.hddCapacity || "",
    graphicsCard: cfg?.graphicsCard || "",
    operatingSystem: cfg?.operatingSystem || "",
    osVersion: cfg?.osVersion || "",
    architecture: cfg?.architecture || "64-bit",
    hostname: cfg?.hostname || "",
    macAddress: cfg?.macAddress || "",
    ipAddress: cfg?.ipAddress || "",
    otherComponents: cfg?.otherComponents || "",
    notes: cfg?.notes || "",
    upgradeDate: new Date().toISOString().slice(0, 10),
    remarks: "",
  };
}

function parseChanges(raw: ConfigUpgrade["changes"]): ConfigChange[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (c): c is ConfigChange =>
      Boolean(c) &&
      typeof c === "object" &&
      "label" in c &&
      "oldValue" in c &&
      "newValue" in c
  ) as ConfigChange[];
}

export default function AssetDetailPage() {
  const params = useParams();
  const id = String(params.id);
  const { user } = useSession();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const canManage = user?.role === "SUPER_ADMIN" || user?.role === "HR_MANAGER";

  const [asset, setAsset] = useState<AssetDetail | null>(null);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsSaving, setDetailsSaving] = useState(false);
  const [detailsForm, setDetailsForm] = useState<DetailsForm>({
    categoryId: "",
    name: "",
    brand: "",
    model: "",
    cpuBrand: "",
    monitorBrand: "",
    serialNumber: "",
    condition: "Good",
    status: "AVAILABLE",
    notes: "",
  });
  const [returnOpen, setReturnOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [configForm, setConfigForm] = useState<ConfigForm>(emptyConfigForm());
  const [configSaving, setConfigSaving] = useState(false);
  const [credOpen, setCredOpen] = useState(false);
  const [revealOpen, setRevealOpen] = useState(false);
  const [returnForm, setReturnForm] = useState({
    condition: "Good",
    returnNotes: "",
    markAvailable: true,
  });
  const [transferForm, setTransferForm] = useState({
    employeeId: "",
    condition: "Good",
    accessories: "",
    remarks: "",
  });
  const [credForm, setCredForm] = useState({
    username: "",
    password: "",
    credentialType: "SYSTEM_LOGIN",
  });
  const [revealForm, setRevealForm] = useState({ credentialId: 0, password: "" });
  const [revealed, setRevealed] = useState<string | null>(null);
  const [docTitle, setDocTitle] = useState("Invoice");
  const [docFile, setDocFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJson<AssetDetail>(`/api/assets/${id}`);
      setAsset(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load asset");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function ensureEmployeesLoaded() {
    if (employees.length) return;
    try {
      const data = await fetchJson<{ items?: EmployeeOption[] }>(
        "/api/employees?lite=1&pageSize=200&status=ACTIVE",
        { cacheTtlMs: 45_000 }
      );
      setEmployees(data.items || []);
    } catch {
      /* optional */
    }
  }

  async function ensureCategoriesLoaded() {
    if (categories.length) return;
    try {
      const data = await fetchJson<{ items?: CategoryOption[] }>("/api/assets/categories", {
        cacheTtlMs: 45_000,
      });
      setCategories(data.items || []);
    } catch {
      /* optional */
    }
  }

  function openDetailsModal() {
    if (!asset) return;
    setError(null);
    setDetailsForm({
      categoryId: String(asset.category.id),
      name: asset.name || "",
      brand: asset.brand || "",
      model: asset.model || "",
      cpuBrand: asset.cpuBrand || "",
      monitorBrand: asset.monitorBrand || "",
      serialNumber: asset.serialNumber || "",
      condition: asset.condition || "Good",
      status: asset.status || "AVAILABLE",
      notes: asset.notes || "",
    });
    setDetailsOpen(true);
    void ensureCategoriesLoaded();
  }

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    setDetailsSaving(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await fetchJson<AssetDetail>(`/api/assets/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          categoryId: detailsForm.categoryId ? Number(detailsForm.categoryId) : undefined,
          name: detailsForm.name.trim(),
          brand: detailsForm.brand.trim() || null,
          model: detailsForm.model.trim() || null,
          cpuBrand: detailsForm.cpuBrand.trim() || null,
          monitorBrand: detailsForm.monitorBrand.trim() || null,
          serialNumber: detailsForm.serialNumber.trim() || null,
          condition: detailsForm.condition,
          status: detailsForm.status,
          notes: detailsForm.notes.trim() || null,
        }),
      });
      setAsset(updated);
      setDetailsOpen(false);
      setMessage("Asset details updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update asset details");
    } finally {
      setDetailsSaving(false);
    }
  }

  async function doReturn(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await fetchJson(`/api/assets/${id}/return`, {
        method: "POST",
        body: JSON.stringify({
          condition: returnForm.condition,
          returnNotes: returnForm.returnNotes || null,
          markAvailable: returnForm.markAvailable,
          returnedAt: new Date().toISOString(),
        }),
      });
      setReturnOpen(false);
      setMessage("Asset marked as returned.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Return failed");
    } finally {
      setBusy(false);
    }
  }

  async function doTransfer(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await fetchJson(`/api/assets/${id}/transfer`, {
        method: "POST",
        body: JSON.stringify({
          employeeId: Number(transferForm.employeeId),
          condition: transferForm.condition,
          accessories: transferForm.accessories || null,
          remarks: transferForm.remarks || null,
        }),
      });
      setTransferOpen(false);
      setMessage("Asset transferred.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Transfer failed");
    } finally {
      setBusy(false);
    }
  }

  async function generateHandover() {
    setBusy(true);
    try {
      const result = await fetchJson<{ url: string }>(`/api/assets/${id}/handover-pdf`, {
        method: "POST",
        body: JSON.stringify({
          assignmentId: asset?.currentAssignment?.id,
        }),
      });
      setMessage("Handover PDF generated.");
      window.open(`${result.url}?download=1`, "_blank");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "PDF generation failed");
    } finally {
      setBusy(false);
    }
  }

  async function saveCredential(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await fetchJson(`/api/assets/${id}/credentials`, {
        method: "POST",
        body: JSON.stringify(credForm),
      });
      setCredOpen(false);
      setCredForm({ username: "", password: "", credentialType: "SYSTEM_LOGIN" });
      setMessage("Credential stored encrypted in vault.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to store credential");
    } finally {
      setBusy(false);
    }
  }

  async function revealCredential(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setRevealed(null);
    try {
      const data = await fetchJson<{ secret: string; username?: string | null }>(
        `/api/assets/${id}/credentials/reveal`,
        {
          method: "POST",
          body: JSON.stringify(revealForm),
        }
      );
      setRevealed(
        `Username: ${data.username || "-"}\nSecret: ${data.secret}\n(Shown once - close when done)`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Reveal failed");
    } finally {
      setBusy(false);
    }
  }

  async function uploadDoc(e: FormEvent) {
    e.preventDefault();
    if (!docFile) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", docFile);
      form.append("title", docTitle);
      await fetchJson(`/api/assets/${id}/documents`, { method: "POST", body: form });
      setDocFile(null);
      setMessage("Document uploaded.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  function openConfigModal() {
    if (!asset) return;
    setError(null);
    setConfigForm(
      configFormFromAsset(asset.systemConfiguration, {
        cpuBrand: asset.cpuBrand,
        monitorBrand: asset.monitorBrand,
      })
    );
    setConfigOpen(true);
  }

  async function saveConfiguration(e: FormEvent) {
    e.preventDefault();
    setConfigSaving(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await fetchJson<AssetDetail>(`/api/assets/${id}/configuration`, {
        method: "PUT",
        body: JSON.stringify({
          systemName: configForm.systemName || null,
          cpuBrand: configForm.cpuBrand || null,
          monitorBrand: configForm.monitorBrand || null,
          processor: configForm.processor || null,
          ramCapacity: configForm.ramCapacity || null,
          storageType: configForm.storageType || null,
          ssdCapacity: configForm.ssdCapacity || null,
          hddCapacity: configForm.hddCapacity || null,
          graphicsCard: configForm.graphicsCard || null,
          operatingSystem: configForm.operatingSystem || null,
          architecture: configForm.architecture || null,
          otherComponents: configForm.otherComponents || null,
          notes: configForm.notes || null,
          upgradeDate: configForm.upgradeDate || null,
          remarks: configForm.remarks || null,
        }),
      });
      setAsset(updated);
      setConfigOpen(false);
      setMessage("System configuration updated. Upgrade history saved.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update configuration");
    } finally {
      setConfigSaving(false);
    }
  }

  if (loading && !asset) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-200" />
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="h-40 animate-pulse rounded-2xl bg-slate-100 lg:col-span-2" />
          <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      </div>
    );
  }
  if (error && !asset) {
    return (
      <Alert variant="error" title="Asset not found">
        {error}
        <div className="mt-3">
          <Link href="/assets">
            <Button size="sm" variant="secondary">
              Back
            </Button>
          </Link>
        </div>
      </Alert>
    );
  }
  if (!asset) return null;

  const cfg = asset.systemConfiguration;
  const categoryCode = (asset.category.code || "").toUpperCase();
  const supportsConfig =
    ["DESKTOP", "LAPTOP", "TABLET", "MOBILE", "OTHER"].includes(categoryCode) ||
    Boolean(cfg) ||
    canManage;
  const upgrades = asset.configurationUpgrades || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Link href="/assets">
            <Button variant="secondary" size="icon" aria-label="Back">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">{asset.assetCode}</h2>
              <Badge variant={statusBadgeVariant(asset.status)}>
                {formatStatusLabel(asset.status)}
              </Badge>
            </div>
            <p className="text-sm text-slate-500">
              {asset.name} · {asset.category.name}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage ? (
            <>
              <Button variant="secondary" onClick={openDetailsModal}>
                <Pencil className="h-4 w-4" />
                Edit details
              </Button>
              <Button variant="secondary" onClick={openConfigModal}>
                <Cpu className="h-4 w-4" />
                Update System Configuration
              </Button>
            </>
          ) : null}
          {asset.currentAssignment ? (
            <>
              <Button variant="secondary" loading={busy} onClick={() => void generateHandover()}>
                <FileText className="h-4 w-4" />
                Handover PDF
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setTransferForm({
                    employeeId: "",
                    condition: asset.condition,
                    accessories: asset.currentAssignment?.accessories || "",
                    remarks: "",
                  });
                  setTransferOpen(true);
                  void ensureEmployeesLoaded();
                }}
              >
                <RefreshCw className="h-4 w-4" />
                Transfer
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setReturnForm({
                    condition: asset.condition,
                    returnNotes: "",
                    markAvailable: true,
                  });
                  setReturnOpen(true);
                }}
              >
                Return
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {message ? <Alert variant="success">{message}</Alert> : null}
      {error ? <Alert variant="error">{error}</Alert> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
            <CardTitle>Asset details</CardTitle>
            {canManage ? (
              <Button size="sm" variant="secondary" onClick={openDetailsModal}>
                <Pencil className="mr-1.5 h-3.5 w-3.5" />
                Edit
              </Button>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Row label="Name" value={asset.name || "—"} />
            <Row label="Category" value={asset.category.name || "—"} />
            <Row label="Brand / Model" value={[asset.brand, asset.model].filter(Boolean).join(" / ") || "—"} />
            <Row label="CPU Brand" value={asset.cpuBrand || "—"} />
            <Row label="Monitor Brand" value={asset.monitorBrand || "—"} />
            <Row label="Serial number" value={asset.serialNumber || "—"} />
            <Row label="Condition" value={asset.condition} />
            <Row label="Status" value={formatStatusLabel(asset.status)} />
            <Row label="Notes" value={asset.notes || "—"} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Current assignment</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {asset.currentAssignment ? (
              <div className="space-y-2">
                <Row
                  label="Employee"
                  value={`${asset.currentAssignment.employee.employeeCode} — ${fullName(
                    asset.currentAssignment.employee.firstName,
                    asset.currentAssignment.employee.lastName
                  )}`}
                />
                <Row
                  label="Department"
                  value={asset.currentAssignment.employee.department?.name || "—"}
                />
                <Row label="Assigned on" value={formatDate(asset.currentAssignment.assignedAt, true)} />
                <Row
                  label="Expected return"
                  value={formatDate(asset.currentAssignment.expectedReturnAt)}
                />
                <Row label="Condition at assign" value={asset.currentAssignment.conditionAtAssign} />
                <Row label="Accessories" value={asset.currentAssignment.accessories || "—"} />
                <Link href={`/employees/${asset.currentAssignment.employee.id}`}>
                  <Button size="sm" variant="secondary" className="mt-2">
                    Open employee profile
                  </Button>
                </Link>
              </div>
            ) : (
              <p className="text-slate-500">Not currently assigned.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {supportsConfig ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
            <div>
              <CardTitle>System configuration</CardTitle>
              <p className="mt-1 text-xs text-slate-500">
                Current hardware specs. Use Update System Configuration after upgrades (e.g. RAM
                8GB → 12GB).
              </p>
            </div>
            {canManage ? (
              <Button size="sm" onClick={openConfigModal}>
                <Cpu className="mr-1.5 h-4 w-4" />
                {cfg ? "Update System Configuration" : "Add System Configuration"}
              </Button>
            ) : null}
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 text-sm">
            {cfg ? (
              <>
                <Row label="System name" value={cfg.systemName || "—"} />
                <Row label="CPU Brand" value={cfg.cpuBrand || asset.cpuBrand || "—"} />
                <Row label="Monitor Brand" value={cfg.monitorBrand || asset.monitorBrand || "—"} />
                <Row label="Processor" value={cfg.processor || "—"} />
                <Row label="RAM" value={cfg.ramCapacity || "—"} />
                <Row label="Primary storage type" value={cfg.storageType || "—"} />
                <Row label="SSD Size" value={cfg.ssdCapacity || "—"} />
                <Row label="HDD" value={cfg.hddCapacity || "—"} />
                <Row label="Graphics" value={cfg.graphicsCard || "—"} />
                <Row label="OS" value={cfg.operatingSystem || "—"} />
                <Row label="Architecture" value={cfg.architecture || "—"} />
                <Row label="Other components" value={cfg.otherComponents || "—"} />
                <Row label="Notes" value={cfg.notes || "—"} />
              </>
            ) : (
              <p className="sm:col-span-2 text-slate-500">
                No system configuration recorded yet.
                {canManage
                  ? " Click Add System Configuration to enter processor, RAM, SSD/HDD, and other specs."
                  : ""}
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Documents</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form className="flex flex-wrap items-end gap-2" onSubmit={uploadDoc}>
            <div>
              <Label>Title</Label>
              <Input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} />
            </div>
            <div>
              <Label>File</Label>
              <Input
                type="file"
                onChange={(e) => setDocFile(e.target.files?.[0] || null)}
              />
            </div>
            <Button type="submit" loading={busy} disabled={!docFile}>
              Upload
            </Button>
          </form>
          {asset.documents?.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>File</TableHead>
                  <TableHead>Uploaded</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {asset.documents.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>{d.title}</TableCell>
                    <TableCell>{d.fileName}</TableCell>
                    <TableCell>{formatDate(d.createdAt, true)}</TableCell>
                    <TableCell>
                      <a href={`/api/files/${d.filePath}`} target="_blank" rel="noreferrer">
                        <Button size="sm" variant="ghost">
                          <Download className="h-4 w-4" />
                        </Button>
                      </a>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-slate-500">No documents uploaded.</p>
          )}
        </CardContent>
      </Card>

      {isSuperAdmin ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>System credentials (encrypted vault)</CardTitle>
              <p className="mt-1 text-xs text-slate-500">
                Passwords are never stored in plain text. Re-authentication required to reveal.
              </p>
            </div>
            <Button size="sm" onClick={() => setCredOpen(true)}>
              <KeyRound className="h-4 w-4" />
              Add credential
            </Button>
          </CardHeader>
          <CardContent>
            {asset.credentialRefs?.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Vault ID</TableHead>
                    <TableHead>Username</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Updated</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {asset.credentialRefs.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-mono text-xs">{c.vaultId}</TableCell>
                      <TableCell>{c.username || "—"}</TableCell>
                      <TableCell>{c.credentialType}</TableCell>
                      <TableCell>{formatDate(c.lastUpdatedAt, true)}</TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setRevealForm({ credentialId: c.id, password: "" });
                            setRevealed(null);
                            setRevealOpen(true);
                          }}
                        >
                          Reveal
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-slate-500">No credentials stored.</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Assignment & status history</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(asset.assignmentHistory || []).map((h) => (
                <TableRow key={h.id}>
                  <TableCell>{formatDate(h.createdAt, true)}</TableCell>
                  <TableCell>{h.action}</TableCell>
                  <TableCell>
                    {[h.fromStatus, h.toStatus].filter(Boolean).join(" → ") || "—"}
                  </TableCell>
                  <TableCell>{h.notes || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {supportsConfig ? (
        <Card>
          <CardHeader>
            <CardTitle>Configuration upgrade activity</CardTitle>
            <p className="mt-1 text-xs text-slate-500">
              Previous specs are retained. Each upgrade shows old → new values and who updated them.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            {upgrades.length === 0 ? (
              <p className="text-sm text-slate-500">No configuration upgrades recorded yet.</p>
            ) : (
              upgrades.map((upgrade) => {
                const changes = parseChanges(upgrade.changes);
                const by =
                  upgrade.updatedBy?.employee
                    ? fullName(
                        upgrade.updatedBy.employee.firstName || "",
                        upgrade.updatedBy.employee.lastName || ""
                      )
                    : upgrade.updatedBy?.email || "—";
                return (
                  <div
                    key={upgrade.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-slate-900">
                          Upgrade on {formatDate(upgrade.upgradeDate)}
                        </p>
                        <p className="text-xs text-slate-500">
                          Logged {formatDate(upgrade.createdAt, true)} · Updated by {by}
                          {upgrade.updatedBy?.employee?.employeeCode
                            ? ` (${upgrade.updatedBy.employee.employeeCode})`
                            : ""}
                        </p>
                      </div>
                      <Badge variant="info">{changes.length} change{changes.length === 1 ? "" : "s"}</Badge>
                    </div>
                    <ul className="mt-3 space-y-1.5 text-sm">
                      {changes.map((c) => (
                        <li key={`${upgrade.id}-${c.field}`} className="flex flex-wrap gap-x-2">
                          <span className="font-medium text-slate-800">{c.label}:</span>
                          <span className="text-slate-500">{c.oldValue || "—"}</span>
                          <span className="text-slate-400">→</span>
                          <span className="font-medium text-emerald-700">{c.newValue || "—"}</span>
                        </li>
                      ))}
                    </ul>
                    {upgrade.remarks ? (
                      <p className="mt-2 text-xs text-slate-600">Remarks: {upgrade.remarks}</p>
                    ) : null}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      ) : null}

      <Modal
        open={detailsOpen}
        onClose={() => !detailsSaving && setDetailsOpen(false)}
        title="Edit asset details"
        description="Update name, brands, serial number, condition, and status."
        footer={
          <>
            <Button
              variant="secondary"
              disabled={detailsSaving}
              onClick={() => setDetailsOpen(false)}
            >
              Cancel
            </Button>
            <Button form="asset-details-form" type="submit" loading={detailsSaving}>
              Save details
            </Button>
          </>
        }
      >
        {error && detailsOpen ? (
          <Alert variant="error" className="mb-3">
            {error}
          </Alert>
        ) : null}
        <form id="asset-details-form" onSubmit={saveDetails} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Category</Label>
              <Select
                required
                value={detailsForm.categoryId}
                onChange={(e) =>
                  setDetailsForm((f) => ({ ...f, categoryId: e.target.value }))
                }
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
                value={detailsForm.name}
                onChange={(e) => setDetailsForm((f) => ({ ...f, name: e.target.value }))}
              />
            </div>
            <div>
              <Label>Brand</Label>
              <Input
                value={detailsForm.brand}
                onChange={(e) => setDetailsForm((f) => ({ ...f, brand: e.target.value }))}
              />
            </div>
            <div>
              <Label>Model</Label>
              <Input
                value={detailsForm.model}
                onChange={(e) => setDetailsForm((f) => ({ ...f, model: e.target.value }))}
              />
            </div>
            <div>
              <Label>CPU Brand</Label>
              <Input
                value={detailsForm.cpuBrand}
                onChange={(e) => setDetailsForm((f) => ({ ...f, cpuBrand: e.target.value }))}
                placeholder="e.g. Intel, AMD"
              />
            </div>
            <div>
              <Label>Monitor Brand</Label>
              <Input
                value={detailsForm.monitorBrand}
                onChange={(e) =>
                  setDetailsForm((f) => ({ ...f, monitorBrand: e.target.value }))
                }
                placeholder="e.g. Dell, LG"
              />
            </div>
            <div>
              <Label>Serial number</Label>
              <Input
                value={detailsForm.serialNumber}
                onChange={(e) =>
                  setDetailsForm((f) => ({ ...f, serialNumber: e.target.value }))
                }
              />
            </div>
            <div>
              <Label>Condition</Label>
              <Select
                value={detailsForm.condition}
                onChange={(e) =>
                  setDetailsForm((f) => ({ ...f, condition: e.target.value }))
                }
              >
                {["New", "Good", "Fair", "Poor", "Damaged"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Status</Label>
              <Select
                value={detailsForm.status}
                onChange={(e) => setDetailsForm((f) => ({ ...f, status: e.target.value }))}
                disabled={Boolean(asset?.currentAssignment)}
              >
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
              {asset?.currentAssignment ? (
                <p className="mt-1 text-xs text-slate-500">
                  Status is locked while assigned. Use Return or Transfer first.
                </p>
              ) : null}
            </div>
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea
              rows={3}
              value={detailsForm.notes}
              onChange={(e) => setDetailsForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={configOpen}
        onClose={() => !configSaving && setConfigOpen(false)}
        title={cfg ? "Update System Configuration" : "Add System Configuration"}
        description="Update processor, RAM, SSD, HDD, and other specs. Previous values are saved in upgrade history."
        footer={
          <>
            <Button
              variant="secondary"
              disabled={configSaving}
              onClick={() => setConfigOpen(false)}
            >
              Cancel
            </Button>
            <Button form="asset-config-form" type="submit" loading={configSaving}>
              Save configuration
            </Button>
          </>
        }
      >
        {error && configOpen ? (
          <Alert variant="error" className="mb-3">
            {error}
          </Alert>
        ) : null}
        <form id="asset-config-form" onSubmit={saveConfiguration} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Upgrade date *</Label>
              <Input
                type="date"
                required
                value={configForm.upgradeDate}
                onChange={(e) => setConfigForm((f) => ({ ...f, upgradeDate: e.target.value }))}
              />
            </div>
            <div>
              <Label>CPU Brand</Label>
              <Input
                value={configForm.cpuBrand}
                onChange={(e) => setConfigForm((f) => ({ ...f, cpuBrand: e.target.value }))}
                placeholder="e.g. Intel, AMD"
              />
            </div>
            <div>
              <Label>Monitor Brand</Label>
              <Input
                value={configForm.monitorBrand}
                onChange={(e) => setConfigForm((f) => ({ ...f, monitorBrand: e.target.value }))}
                placeholder="e.g. Dell, LG, Samsung"
              />
            </div>
            <div>
              <Label>Processor / CPU</Label>
              <Input
                value={configForm.processor}
                onChange={(e) => setConfigForm((f) => ({ ...f, processor: e.target.value }))}
                placeholder="e.g. Intel i5-12400"
              />
            </div>
            <div>
              <Label>RAM</Label>
              <Input
                value={configForm.ramCapacity}
                onChange={(e) => setConfigForm((f) => ({ ...f, ramCapacity: e.target.value }))}
                placeholder="e.g. 12GB"
              />
            </div>
            <div>
              <Label>Primary storage type</Label>
              <Select
                value={configForm.storageType}
                onChange={(e) => setConfigForm((f) => ({ ...f, storageType: e.target.value }))}
              >
                {["SSD", "HDD", "NVMe", "Hybrid", "Other"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label>SSD Size</Label>
              <Input
                value={configForm.ssdCapacity}
                onChange={(e) => setConfigForm((f) => ({ ...f, ssdCapacity: e.target.value }))}
                placeholder="e.g. 512GB"
              />
            </div>
            <div>
              <Label>HDD</Label>
              <Input
                value={configForm.hddCapacity}
                onChange={(e) => setConfigForm((f) => ({ ...f, hddCapacity: e.target.value }))}
                placeholder="e.g. 1TB"
              />
            </div>
            <div>
              <Label>Graphics card</Label>
              <Input
                value={configForm.graphicsCard}
                onChange={(e) => setConfigForm((f) => ({ ...f, graphicsCard: e.target.value }))}
              />
            </div>
            <div>
              <Label>Operating system</Label>
              <Input
                value={configForm.operatingSystem}
                onChange={(e) =>
                  setConfigForm((f) => ({ ...f, operatingSystem: e.target.value }))
                }
              />
            </div>
            <div>
              <Label>System name</Label>
              <Input
                value={configForm.systemName}
                onChange={(e) => setConfigForm((f) => ({ ...f, systemName: e.target.value }))}
              />
            </div>
            <div>
              <Label>Architecture</Label>
              <Select
                value={configForm.architecture}
                onChange={(e) => setConfigForm((f) => ({ ...f, architecture: e.target.value }))}
              >
                {["64-bit", "ARM", "32-bit", "Other"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <Label>Other components</Label>
            <Input
              value={configForm.otherComponents}
              onChange={(e) =>
                setConfigForm((f) => ({ ...f, otherComponents: e.target.value }))
              }
              placeholder="e.g. Webcam, docking station"
            />
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea
              rows={2}
              value={configForm.notes}
              onChange={(e) => setConfigForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </div>
          <div>
            <Label>Upgrade remarks</Label>
            <Textarea
              rows={2}
              value={configForm.remarks}
              onChange={(e) => setConfigForm((f) => ({ ...f, remarks: e.target.value }))}
              placeholder="e.g. RAM upgraded from 8GB to 12GB"
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={returnOpen}
        onClose={() => setReturnOpen(false)}
        title="Return asset"
        footer={
          <>
            <Button variant="secondary" onClick={() => setReturnOpen(false)}>
              Cancel
            </Button>
            <Button loading={busy} form="return-form">
              Confirm return
            </Button>
          </>
        }
      >
        <form id="return-form" className="space-y-3" onSubmit={doReturn}>
          <div>
            <Label>Condition on return</Label>
            <Select
              value={returnForm.condition}
              onChange={(e) => setReturnForm({ ...returnForm, condition: e.target.value })}
            >
              {["Good", "Fair", "Poor", "Damaged"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Damage / missing accessory notes</Label>
            <Textarea
              value={returnForm.returnNotes}
              onChange={(e) => setReturnForm({ ...returnForm, returnNotes: e.target.value })}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={returnForm.markAvailable}
              onChange={(e) =>
                setReturnForm({ ...returnForm, markAvailable: e.target.checked })
              }
            />
            Mark asset as Available after return
          </label>
        </form>
      </Modal>

      <Modal
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Transfer asset"
        footer={
          <>
            <Button variant="secondary" onClick={() => setTransferOpen(false)}>
              Cancel
            </Button>
            <Button loading={busy} form="transfer-form">
              Transfer
            </Button>
          </>
        }
      >
        <form id="transfer-form" className="space-y-3" onSubmit={doTransfer}>
          <div>
            <Label>New employee</Label>
            <Select
              required
              value={transferForm.employeeId}
              onChange={(e) => setTransferForm({ ...transferForm, employeeId: e.target.value })}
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
            <Label>Condition</Label>
            <Select
              value={transferForm.condition}
              onChange={(e) => setTransferForm({ ...transferForm, condition: e.target.value })}
            >
              {["Good", "Fair", "Poor", "Damaged"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Accessories</Label>
            <Input
              value={transferForm.accessories}
              onChange={(e) => setTransferForm({ ...transferForm, accessories: e.target.value })}
            />
          </div>
          <div>
            <Label>Remarks</Label>
            <Textarea
              value={transferForm.remarks}
              onChange={(e) => setTransferForm({ ...transferForm, remarks: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={credOpen}
        onClose={() => setCredOpen(false)}
        title="Store system credential"
        description="Secret is encrypted with AES-256-GCM. Plain passwords are never saved in MySQL."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCredOpen(false)}>
              Cancel
            </Button>
            <Button loading={busy} form="cred-form">
              Encrypt & save
            </Button>
          </>
        }
      >
        <form id="cred-form" className="space-y-3" onSubmit={saveCredential}>
          <div>
            <Label>Username</Label>
            <Input
              value={credForm.username}
              onChange={(e) => setCredForm({ ...credForm, username: e.target.value })}
            />
          </div>
          <div>
            <Label>Password / secret</Label>
            <Input
              type="password"
              required
              value={credForm.password}
              onChange={(e) => setCredForm({ ...credForm, password: e.target.value })}
            />
          </div>
          <div>
            <Label>Credential type</Label>
            <Input
              value={credForm.credentialType}
              onChange={(e) => setCredForm({ ...credForm, credentialType: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={revealOpen}
        onClose={() => {
          setRevealOpen(false);
          setRevealed(null);
        }}
        title="Re-authenticate to reveal credential"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setRevealOpen(false);
                setRevealed(null);
              }}
            >
              Close
            </Button>
            {!revealed ? (
              <Button loading={busy} form="reveal-form">
                Reveal
              </Button>
            ) : null}
          </>
        }
      >
        {revealed ? (
          <pre className="whitespace-pre-wrap rounded-lg bg-slate-900 p-3 text-sm text-emerald-300">
            {revealed}
          </pre>
        ) : (
          <form id="reveal-form" className="space-y-3" onSubmit={revealCredential}>
            <p className="text-sm text-slate-600">
              Enter your account password. This access is audit-logged.
            </p>
            <div>
              <Label>Your password</Label>
              <Input
                type="password"
                required
                value={revealForm.password}
                onChange={(e) => setRevealForm({ ...revealForm, password: e.target.value })}
              />
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-3 border-b border-slate-100 py-1.5 last:border-0">
      <div className="w-40 shrink-0 text-slate-500">{label}</div>
      <div className="min-w-0 flex-1 font-medium text-slate-800">{value}</div>
    </div>
  );
}
