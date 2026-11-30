"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { dateInputValue, formatDate } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageLoader } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Tab =
  | "company"
  | "departments"
  | "designations"
  | "holidays"
  | "leaveTypes"
  | "payroll"
  | "smtp"
  | "googleDrive";

type SmtpForm = {
  enabled: boolean;
  host: string;
  port: string;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
  hasPassword?: boolean;
};

type GoogleDriveForm = {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  apiKeyOnly?: boolean;
  redirectUri: string;
  apiKey: string;
  folderId: string;
  folderUrl: string;
  autoSync: boolean;
  syncIntervalMinutes: string;
  connected?: boolean;
  oauthConnected?: boolean;
  connectionType?: "oauth" | "api_key" | "none";
  connectedEmail?: string;
  ready?: boolean;
  lastSyncAt?: string | null;
  lastSyncStatus?: string;
  lastSyncMessage?: string;
  lastSyncScanned?: number;
  lastSyncImported?: number;
  lastSyncSkipped?: number;
  lastSyncDuplicates?: number;
  totalImported?: number;
  candidatesFromDrive?: number;
  pendingReview?: number;
  lastSyncErrors?: Array<{ fileId: string; fileName: string; error: string }>;
  hasClientSecret?: boolean;
  hasApiKey?: boolean;
};

type SettingMap = Record<string, unknown>;
type NamedItem = {
  id: number;
  name: string;
  code?: string | null;
  departmentId?: number | null;
  isActive?: boolean;
};
type Holiday = { id: number; name: string; date: string; isOptional?: boolean };
type LeaveType = {
  id: number;
  name: string;
  code: string;
  annualAllocation: number;
  isPaid: boolean;
  isActive: boolean;
};

function asList<T>(data: T[] | { items?: T[] } | null | undefined): T[] {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  return data.items || [];
}

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>("company");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [company, setCompany] = useState({
    company_name: "",
    company_email: "",
    company_phone: "",
    company_address: "",
    company_logo: "",
    office_start_time: "09:30",
    office_end_time: "18:30",
    late_after_minutes: "15",
    employee_id_prefix: "EMP",
    saturday_off_policy: "ALTERNATE_2_4",
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState("/letterhead/logo.png");

  const [departments, setDepartments] = useState<NamedItem[]>([]);
  const [designations, setDesignations] = useState<NamedItem[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);

  const [deptForm, setDeptForm] = useState({ name: "", code: "" });
  const [desForm, setDesForm] = useState({ name: "", departmentId: "" });
  const [holidayForm, setHolidayForm] = useState({ name: "", date: dateInputValue(new Date()) });
  const [leaveForm, setLeaveForm] = useState({
    name: "",
    code: "",
    annualAllocation: "12",
    isPaid: true,
  });
  const [payroll, setPayroll] = useState({
    salary_divisor_type: "FIXED_30",
    late_penalty_amount: "200",
    late_penalty_after_count: "3",
    early_departure_penalty_amount: "0",
    half_day_deduction_factor: "0.5",
    holidays_are_paid: true,
    weekly_offs_are_paid: true,
    pf_enabled: false,
    pf_employee_percent: "12",
    esi_enabled: false,
    esi_employee_percent: "0.75",
    esi_wage_ceiling: "21000",
    professional_tax_amount: "0",
    professional_tax_threshold: "0",
  });
  const [smtp, setSmtp] = useState<SmtpForm>({
    enabled: false,
    host: "smtp.gmail.com",
    port: "587",
    secure: false,
    user: "",
    pass: "",
    fromName: "HR Management",
    fromEmail: "",
    hasPassword: false,
  });
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [drive, setDrive] = useState<GoogleDriveForm>({
    enabled: false,
    clientId: "",
    clientSecret: "",
    redirectUri: "",
    apiKey: "",
    folderId: "",
    folderUrl: "",
    autoSync: true,
    syncIntervalMinutes: "15",
  });
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [driveSyncing, setDriveSyncing] = useState(false);
  const [driveTesting, setDriveTesting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [settings, deps, des, hol, lt, payrollSettings, smtpSettings, driveSettings] =
        await Promise.all([
        fetchJson<SettingMap>("/api/settings").catch(() => ({}) as SettingMap),
        fetchJson<NamedItem[] | { items?: NamedItem[] }>("/api/departments", {
          cacheTtlMs: REF_CACHE_TTL_MS,
        }),
        fetchJson<NamedItem[] | { items?: NamedItem[] }>("/api/designations", {
          cacheTtlMs: REF_CACHE_TTL_MS,
        }),
        fetchJson<Holiday[] | { items?: Holiday[] }>("/api/holidays", {
          cacheTtlMs: REF_CACHE_TTL_MS,
        }),
        fetchJson<LeaveType[] | { items?: LeaveType[] }>("/api/leaves/types", {
          cacheTtlMs: REF_CACHE_TTL_MS,
        }),
        fetchJson<SettingMap>("/api/payroll/settings").catch(() => ({}) as SettingMap),
        fetchJson<SmtpForm & { configured?: boolean; hasPassword?: boolean }>(
          "/api/settings/smtp"
        ).catch(() => null),
        fetchJson<GoogleDriveForm>("/api/settings/google-drive?stats=1").catch(() => null),
      ]);

      const logoPath = String(settings.company_logo ?? "");
      setCompany((prev) => ({
        company_name: String(settings.company_name ?? prev.company_name ?? ""),
        company_email: String(settings.company_email ?? prev.company_email ?? ""),
        company_phone: String(settings.company_phone ?? prev.company_phone ?? ""),
        company_address: String(settings.company_address ?? prev.company_address ?? ""),
        company_logo: logoPath,
        office_start_time: String(settings.office_start_time ?? prev.office_start_time),
        office_end_time: String(settings.office_end_time ?? prev.office_end_time),
        late_after_minutes: String(settings.late_after_minutes ?? prev.late_after_minutes),
        employee_id_prefix: String(settings.employee_id_prefix ?? prev.employee_id_prefix),
        saturday_off_policy: String(
          settings.saturday_off_policy ?? prev.saturday_off_policy
        ),
      }));
      setLogoPreview(`/letterhead/logo.png?v=${encodeURIComponent(logoPath || "1")}`);
      setDepartments(asList(deps));
      setDesignations(asList(des));
      setHolidays(asList(hol));
      setLeaveTypes(asList(lt));
      setPayroll((prev) => ({
        salary_divisor_type: String(payrollSettings.salary_divisor_type ?? prev.salary_divisor_type),
        late_penalty_amount: String(payrollSettings.late_penalty_amount ?? prev.late_penalty_amount),
        late_penalty_after_count: String(
          payrollSettings.late_penalty_after_count ?? prev.late_penalty_after_count
        ),
        early_departure_penalty_amount: String(
          payrollSettings.early_departure_penalty_amount ?? prev.early_departure_penalty_amount
        ),
        half_day_deduction_factor: String(
          payrollSettings.half_day_deduction_factor ?? prev.half_day_deduction_factor
        ),
        holidays_are_paid: Boolean(
          payrollSettings.holidays_are_paid ?? prev.holidays_are_paid
        ),
        weekly_offs_are_paid: Boolean(
          payrollSettings.weekly_offs_are_paid ?? prev.weekly_offs_are_paid
        ),
        pf_enabled: Boolean(payrollSettings.pf_enabled ?? prev.pf_enabled),
        pf_employee_percent: String(
          payrollSettings.pf_employee_percent ?? prev.pf_employee_percent
        ),
        esi_enabled: Boolean(payrollSettings.esi_enabled ?? prev.esi_enabled),
        esi_employee_percent: String(
          payrollSettings.esi_employee_percent ?? prev.esi_employee_percent
        ),
        esi_wage_ceiling: String(payrollSettings.esi_wage_ceiling ?? prev.esi_wage_ceiling),
        professional_tax_amount: String(
          payrollSettings.professional_tax_amount ?? prev.professional_tax_amount
        ),
        professional_tax_threshold: String(
          payrollSettings.professional_tax_threshold ?? prev.professional_tax_threshold
        ),
      }));
      if (smtpSettings) {
        setSmtp({
          enabled: Boolean(smtpSettings.enabled),
          host: String(smtpSettings.host || "smtp.gmail.com"),
          port: String(smtpSettings.port || 587),
          secure: Boolean(smtpSettings.secure),
          user: String(smtpSettings.user || ""),
          pass: "",
          fromName: String(smtpSettings.fromName || "HR Management"),
          fromEmail: String(smtpSettings.fromEmail || ""),
          hasPassword: Boolean(smtpSettings.hasPassword),
        });
      }
      if (driveSettings) {
        setDrive({
          enabled: Boolean(driveSettings.enabled),
          clientId: String(driveSettings.clientId || ""),
          clientSecret: "",
          redirectUri: String(driveSettings.redirectUri || ""),
          apiKey: "",
          folderId: String(driveSettings.folderId || ""),
          folderUrl: String(driveSettings.folderUrl || ""),
          autoSync: driveSettings.autoSync !== false,
          syncIntervalMinutes: String(driveSettings.syncIntervalMinutes || 15),
          connected: Boolean(driveSettings.connected),
          oauthConnected: Boolean(driveSettings.oauthConnected),
          connectionType: (driveSettings.connectionType as GoogleDriveForm["connectionType"]) || "none",
          connectedEmail: String(driveSettings.connectedEmail || ""),
          ready: Boolean(driveSettings.ready),
          lastSyncAt: driveSettings.lastSyncAt || null,
          lastSyncStatus: driveSettings.lastSyncStatus || "idle",
          lastSyncMessage: driveSettings.lastSyncMessage || "",
          lastSyncScanned: driveSettings.lastSyncScanned || 0,
          lastSyncImported: driveSettings.lastSyncImported || 0,
          lastSyncSkipped: driveSettings.lastSyncSkipped || 0,
          lastSyncDuplicates: driveSettings.lastSyncDuplicates || 0,
          totalImported: driveSettings.totalImported || 0,
          candidatesFromDrive: driveSettings.candidatesFromDrive || 0,
          pendingReview: driveSettings.pendingReview || 0,
          lastSyncErrors: driveSettings.lastSyncErrors || [],
          hasClientSecret: Boolean(driveSettings.hasClientSecret),
          hasApiKey: Boolean(driveSettings.hasApiKey),
          apiKeyOnly: Boolean(driveSettings.apiKeyOnly),
        });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    if (tabParam === "googleDrive") setTab("googleDrive");
    if (params.get("drive_connected") === "1") {
      setSuccess("Google Drive connected successfully.");
      setTab("googleDrive");
    }
    const driveErr = params.get("drive_error");
    if (driveErr) {
      setError(decodeURIComponent(driveErr));
      setTab("googleDrive");
    }
  }, []);

  async function saveCompany(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await fetchJson("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          company_name: company.company_name,
          company_email: company.company_email,
          company_phone: company.company_phone,
          company_address: company.company_address,
          office_start_time: company.office_start_time,
          office_end_time: company.office_end_time,
          late_after_minutes: Number(company.late_after_minutes),
          employee_id_prefix: company.employee_id_prefix,
          saturday_off_policy: company.saturday_off_policy,
          weekly_working_days: [1, 2, 3, 4, 5, 6],
        }),
      });

      if (logoFile) {
        const data = new FormData();
        data.append("logo", logoFile);
        const logoResult = await fetchJson<{ publicUrl?: string; company_logo?: string }>(
          "/api/settings/logo",
          { method: "POST", body: data }
        );
        setLogoFile(null);
        setLogoPreview(logoResult.publicUrl || `/letterhead/logo.png?v=${Date.now()}`);
        setCompany((c) => ({
          ...c,
          company_logo: logoResult.company_logo || c.company_logo,
        }));
      }

      setSuccess("Company settings saved. Logo is applied on document templates.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function addDepartment(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/departments", {
        method: "POST",
        body: JSON.stringify(deptForm),
      });
      setDeptForm({ name: "", code: "" });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add department");
    } finally {
      setSaving(false);
    }
  }

  async function addDesignation(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/designations", {
        method: "POST",
        body: JSON.stringify({
          name: desForm.name,
          departmentId: desForm.departmentId ? Number(desForm.departmentId) : null,
        }),
      });
      setDesForm({ name: "", departmentId: "" });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add designation");
    } finally {
      setSaving(false);
    }
  }

  async function addHoliday(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/holidays", {
        method: "POST",
        body: JSON.stringify(holidayForm),
      });
      setHolidayForm({ name: "", date: dateInputValue(new Date()) });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add holiday");
    } finally {
      setSaving(false);
    }
  }

  async function addLeaveType(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/leaves/types", {
        method: "POST",
        body: JSON.stringify({
          name: leaveForm.name,
          code: leaveForm.code,
          annualAllocation: Number(leaveForm.annualAllocation),
          isPaid: leaveForm.isPaid,
        }),
      });
      setLeaveForm({ name: "", code: "", annualAllocation: "12", isPaid: true });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add leave type");
    } finally {
      setSaving(false);
    }
  }

  async function savePayroll(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await fetchJson("/api/payroll/settings", {
        method: "PUT",
        body: JSON.stringify({
          salary_divisor_type: payroll.salary_divisor_type,
          late_penalty_amount: Number(payroll.late_penalty_amount),
          late_penalty_after_count: Number(payroll.late_penalty_after_count),
          early_departure_penalty_amount: Number(payroll.early_departure_penalty_amount),
          half_day_deduction_factor: Number(payroll.half_day_deduction_factor),
          holidays_are_paid: payroll.holidays_are_paid,
          weekly_offs_are_paid: payroll.weekly_offs_are_paid,
          pf_enabled: payroll.pf_enabled,
          pf_employee_percent: Number(payroll.pf_employee_percent),
          esi_enabled: payroll.esi_enabled,
          esi_employee_percent: Number(payroll.esi_employee_percent),
          esi_wage_ceiling: Number(payroll.esi_wage_ceiling),
          professional_tax_amount: Number(payroll.professional_tax_amount),
          professional_tax_threshold: Number(payroll.professional_tax_threshold),
        }),
      });
      setSuccess("Payroll settings saved.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function saveSmtp(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const payload: Record<string, unknown> = {
        enabled: smtp.enabled,
        host: smtp.host,
        port: Number(smtp.port) || 587,
        secure: smtp.secure,
        user: smtp.user,
        fromName: smtp.fromName,
        fromEmail: smtp.fromEmail,
      };
      if (smtp.pass.trim()) payload.pass = smtp.pass.trim();

      const saved = await fetchJson<SmtpForm & { hasPassword?: boolean }>("/api/settings/smtp", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      setSmtp((prev) => ({
        ...prev,
        enabled: Boolean(saved.enabled),
        host: String(saved.host || prev.host),
        port: String(saved.port || prev.port),
        secure: Boolean(saved.secure),
        user: String(saved.user || ""),
        fromName: String(saved.fromName || prev.fromName),
        fromEmail: String(saved.fromEmail || ""),
        pass: "",
        hasPassword: Boolean(saved.hasPassword),
      }));
      setSuccess("SMTP settings saved. You can now email certificates to employees.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save SMTP settings");
    } finally {
      setSaving(false);
    }
  }

  async function testSmtp() {
    setSmtpTesting(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await fetchJson<{ message?: string }>("/api/settings/smtp", {
        method: "POST",
        body: JSON.stringify({ action: "test", to: smtp.fromEmail || undefined }),
      });
      setSuccess(result.message || "Test email sent.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "SMTP test failed");
    } finally {
      setSmtpTesting(false);
    }
  }

  function applyDriveStats(saved: GoogleDriveForm) {
    setDrive((d) => ({
      ...d,
      ...saved,
      clientSecret: "",
      apiKey: "",
      syncIntervalMinutes: String(saved.syncIntervalMinutes || 15),
    }));
  }

  async function saveGoogleDrive(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const folderLink = (drive.folderUrl || drive.folderId).trim();
      const clientId = drive.clientId.trim();
      const apiKey = drive.apiKey.trim();
      const swappedHint =
        /^AIza/.test(clientId) || /\.apps\.googleusercontent\.com$/i.test(apiKey)
          ? " Swapped API key / Client ID fields were auto-corrected."
          : "";
      const saved = await fetchJson<GoogleDriveForm>("/api/settings/google-drive", {
        method: "PUT",
        body: JSON.stringify({
          enabled: drive.enabled,
          clientId: drive.clientId,
          clientSecret: drive.clientSecret || undefined,
          redirectUri: drive.redirectUri,
          apiKey: drive.apiKey || undefined,
          folderUrl: folderLink,
          folderId: folderLink,
          autoSync: drive.autoSync,
          syncIntervalMinutes: Number(drive.syncIntervalMinutes) || 15,
        }),
      });
      applyDriveStats(saved);
      // Clear password fields after save so placeholders show "saved"
      setDrive((d) => ({
        ...d,
        clientId: saved.clientId || d.clientId,
        clientSecret: "",
        apiKey: "",
        hasClientSecret: saved.hasClientSecret,
        hasApiKey: saved.hasApiKey,
      }));
      setSuccess(`Google Drive Integration settings saved.${swappedHint}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save Google Drive settings");
    } finally {
      setSaving(false);
    }
  }

  async function refreshDriveStats() {
    try {
      const saved = await fetchJson<GoogleDriveForm>("/api/settings/google-drive?stats=1");
      applyDriveStats(saved);
    } catch {
      /* optional */
    }
  }

  async function connectGoogleDrive() {
    setDriveConnecting(true);
    setError(null);
    try {
      const data = await fetchJson<{ authUrl: string }>(
        "/api/integrations/google-drive/oauth/start"
      );
      window.location.href = data.authUrl;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to start Google OAuth");
      setDriveConnecting(false);
    }
  }

  async function disconnectGoogleDrive() {
    setSaving(true);
    setError(null);
    try {
      const saved = await fetchJson<GoogleDriveForm>("/api/settings/google-drive", {
        method: "PUT",
        body: JSON.stringify({ disconnect: true }),
      });
      applyDriveStats(saved);
      setSuccess(
        saved.hasApiKey
          ? "OAuth disconnected. API key connection remains active."
          : "Google Drive disconnected."
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Disconnect failed");
    } finally {
      setSaving(false);
    }
  }

  async function testDriveConnection() {
    if (!drive.connected && !drive.hasApiKey) {
      setError(
        "Save an API key or click Connect Drive (OAuth), then Test Connection."
      );
      setTab("googleDrive");
      return;
    }
    setDriveTesting(true);
    setError(null);
    try {
      const result = await fetchJson<{
        ok: boolean;
        mode: string;
        fileCount: number;
        message: string;
        stats?: GoogleDriveForm;
      }>("/api/integrations/google-drive/test", { method: "POST" });
      if (result.stats) applyDriveStats(result.stats);
      else await refreshDriveStats();
      setSuccess(result.message || "Drive connection OK.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Connection test failed");
      await refreshDriveStats();
    } finally {
      setDriveTesting(false);
    }
  }

  async function runDriveSync() {
    if (!drive.connected && !drive.hasApiKey) {
      setError(
        "Google Drive is not connected. Save an API key or click Connect Drive (OAuth), then Sync Now."
      );
      setTab("googleDrive");
      return;
    }
    setDriveSyncing(true);
    setError(null);
    setDrive((d) => ({ ...d, lastSyncStatus: "syncing", lastSyncMessage: "Synchronization in progress…" }));
    try {
      const result = await fetchJson<{
        imported: number;
        skipped: number;
        duplicates: number;
        scanned: number;
        errors: unknown[];
        stats?: GoogleDriveForm;
      }>("/api/integrations/google-drive/sync", {
        method: "POST",
        body: JSON.stringify({ force: true }),
      });
      if (result.stats) applyDriveStats(result.stats);
      else await refreshDriveStats();
      setSuccess(
        `Sync complete: ${result.imported} imported · ${result.skipped} skipped · ${result.duplicates} duplicates · ${result.scanned} scanned.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sync failed");
      await refreshDriveStats();
    } finally {
      setDriveSyncing(false);
    }
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "company", label: "Company" },
    { key: "departments", label: "Departments" },
    { key: "designations", label: "Designations" },
    { key: "holidays", label: "Holidays" },
    { key: "leaveTypes", label: "Leave types" },
    { key: "payroll", label: "Payroll" },
    { key: "smtp", label: "Email / SMTP" },
    { key: "googleDrive", label: "Google Drive Integration" },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Settings</h2>
        <p className="text-sm text-slate-500">Company configuration and master data.</p>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setSuccess(null);
              setTab(t.key);
            }}
            className={`rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
              tab === t.key ? "bg-primary text-white" : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          <PageLoader label="Loading settings..." />
          <div className="h-48 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      ) : null}

      {!loading ? (
        <>

      {tab === "company" ? (
        <form onSubmit={saveCompany}>
          <Card>
            <CardHeader>
              <CardTitle>Company settings</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <Label>Company logo</Label>
                <p className="mt-1 text-xs text-slate-500">
                  Used on salary slips, certificates, and all document templates (header).
                </p>
                <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex h-24 w-48 items-center justify-center rounded-lg border border-slate-200 bg-slate-900 p-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={logoPreview}
                      alt="Company logo"
                      className="max-h-full max-w-full object-contain"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = "/letterhead/logo.jpeg";
                      }}
                    />
                  </div>
                  <div className="flex-1 space-y-2">
                    <Input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        setLogoFile(file);
                        if (file) setLogoPreview(URL.createObjectURL(file));
                      }}
                    />
                    <p className="text-xs text-slate-500">PNG, JPG, or WEBP. Max 5MB.</p>
                  </div>
                </div>
              </div>
              {(
                [
                  ["company_name", "Company name"],
                  ["company_email", "Email"],
                  ["company_phone", "Phone"],
                  ["company_address", "Address"],
                  ["office_start_time", "Office start"],
                  ["office_end_time", "Office end"],
                  ["late_after_minutes", "Late after (minutes)"],
                  ["employee_id_prefix", "Employee ID prefix"],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <Label htmlFor={key}>{label}</Label>
                  <Input
                    id={key}
                    value={company[key]}
                    onChange={(e) => setCompany((c) => ({ ...c, [key]: e.target.value }))}
                  />
                </div>
              ))}
              <div className="sm:col-span-2">
                <Label htmlFor="saturday_off_policy">Weekly offs</Label>
                <select
                  id="saturday_off_policy"
                  className="mt-1.5 flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  value={company.saturday_off_policy}
                  onChange={(e) =>
                    setCompany((c) => ({ ...c, saturday_off_policy: e.target.value }))
                  }
                >
                  <option value="ALTERNATE_2_4">
                    Sunday off + Alternate Saturday (2nd &amp; 4th) off
                  </option>
                  <option value="ALTERNATE_1_3">
                    Sunday off + Alternate Saturday (1st &amp; 3rd) off
                  </option>
                  <option value="ALL">Sunday off + All Saturdays off</option>
                  <option value="NONE">Sunday off only (all Saturdays working)</option>
                </select>
                <p className="mt-1 text-xs text-slate-500">
                  Sunday is permanently weekly off. Saturday follows the alternate-off policy above.
                </p>
              </div>
            </CardContent>
            <CardFooter>
              <Button type="submit" loading={saving}>
                Save settings
              </Button>
            </CardFooter>
          </Card>
        </form>
      ) : null}

      {tab === "departments" ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Add department</CardTitle>
            </CardHeader>
            <form onSubmit={addDepartment}>
              <CardContent className="space-y-3">
                <div>
                  <Label>Name</Label>
                  <Input
                    required
                    value={deptForm.name}
                    onChange={(e) => setDeptForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>Code</Label>
                  <Input
                    value={deptForm.code}
                    onChange={(e) => setDeptForm((f) => ({ ...f, code: e.target.value }))}
                  />
                </div>
              </CardContent>
              <CardFooter>
                <Button type="submit" loading={saving}>
                  Add
                </Button>
              </CardFooter>
            </form>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {departments.length === 0 ? (
                <div className="p-5">
                  <EmptyState title="No departments" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Code</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {departments.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell className="font-medium">{d.name}</TableCell>
                        <TableCell>{d.code || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "designations" ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Add designation</CardTitle>
            </CardHeader>
            <form onSubmit={addDesignation}>
              <CardContent className="space-y-3">
                <div>
                  <Label>Name</Label>
                  <Input
                    required
                    value={desForm.name}
                    onChange={(e) => setDesForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>Department</Label>
                  <select
                    className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm shadow-sm"
                    value={desForm.departmentId}
                    onChange={(e) => setDesForm((f) => ({ ...f, departmentId: e.target.value }))}
                  >
                    <option value="">Optional</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </CardContent>
              <CardFooter>
                <Button type="submit" loading={saving}>
                  Add
                </Button>
              </CardFooter>
            </form>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {designations.length === 0 ? (
                <div className="p-5">
                  <EmptyState title="No designations" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Department</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {designations.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell className="font-medium">{d.name}</TableCell>
                        <TableCell>
                          {departments.find((dep) => dep.id === d.departmentId)?.name || "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "holidays" ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Add holiday</CardTitle>
            </CardHeader>
            <form onSubmit={addHoliday}>
              <CardContent className="space-y-3">
                <div>
                  <Label>Name</Label>
                  <Input
                    required
                    value={holidayForm.name}
                    onChange={(e) => setHolidayForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>Date</Label>
                  <Input
                    type="date"
                    required
                    value={holidayForm.date}
                    onChange={(e) => setHolidayForm((f) => ({ ...f, date: e.target.value }))}
                  />
                </div>
              </CardContent>
              <CardFooter>
                <Button type="submit" loading={saving}>
                  Add
                </Button>
              </CardFooter>
            </form>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {holidays.length === 0 ? (
                <div className="p-5">
                  <EmptyState title="No holidays" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Date</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {holidays.map((h) => (
                      <TableRow key={h.id}>
                        <TableCell className="font-medium">{h.name}</TableCell>
                        <TableCell>{formatDate(h.date)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "leaveTypes" ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Add leave type</CardTitle>
            </CardHeader>
            <form onSubmit={addLeaveType}>
              <CardContent className="space-y-3">
                <div>
                  <Label>Name</Label>
                  <Input
                    required
                    value={leaveForm.name}
                    onChange={(e) => setLeaveForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>Code</Label>
                  <Input
                    required
                    value={leaveForm.code}
                    onChange={(e) => setLeaveForm((f) => ({ ...f, code: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>Annual allocation</Label>
                  <Input
                    type="number"
                    required
                    value={leaveForm.annualAllocation}
                    onChange={(e) =>
                      setLeaveForm((f) => ({ ...f, annualAllocation: e.target.value }))
                    }
                  />
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={leaveForm.isPaid}
                    onChange={(e) => setLeaveForm((f) => ({ ...f, isPaid: e.target.checked }))}
                  />
                  Paid leave
                </label>
              </CardContent>
              <CardFooter>
                <Button type="submit" loading={saving}>
                  Add
                </Button>
              </CardFooter>
            </form>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {leaveTypes.length === 0 ? (
                <div className="p-5">
                  <EmptyState title="No leave types" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Code</TableHead>
                      <TableHead>Allocation</TableHead>
                      <TableHead>Paid</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {leaveTypes.map((lt) => (
                      <TableRow key={lt.id}>
                        <TableCell className="font-medium">{lt.name}</TableCell>
                        <TableCell>{lt.code}</TableCell>
                        <TableCell>{lt.annualAllocation}</TableCell>
                        <TableCell>{lt.isPaid ? "Yes" : "No"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "payroll" ? (
        <form onSubmit={savePayroll}>
          <Card>
            <CardHeader>
              <CardTitle>Payroll rules</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Salary divisor</Label>
                <select
                  className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  value={payroll.salary_divisor_type}
                  onChange={(e) =>
                    setPayroll((p) => ({ ...p, salary_divisor_type: e.target.value }))
                  }
                >
                  <option value="FIXED_30">Fixed 30 days</option>
                  <option value="CALENDAR_DAYS">Calendar days</option>
                  <option value="WORKING_DAYS">Working days</option>
                </select>
              </div>
              <div>
                <Label>Half-day deduction factor</Label>
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  max="1"
                  value={payroll.half_day_deduction_factor}
                  onChange={(e) =>
                    setPayroll((p) => ({ ...p, half_day_deduction_factor: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label>Late penalty amount</Label>
                <Input
                  type="number"
                  value={payroll.late_penalty_amount}
                  onChange={(e) =>
                    setPayroll((p) => ({ ...p, late_penalty_amount: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label>Late penalty after (count)</Label>
                <Input
                  type="number"
                  value={payroll.late_penalty_after_count}
                  onChange={(e) =>
                    setPayroll((p) => ({ ...p, late_penalty_after_count: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label>Early departure penalty</Label>
                <Input
                  type="number"
                  value={payroll.early_departure_penalty_amount}
                  onChange={(e) =>
                    setPayroll((p) => ({
                      ...p,
                      early_departure_penalty_amount: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="flex flex-col justify-end gap-2 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={payroll.holidays_are_paid}
                    onChange={(e) =>
                      setPayroll((p) => ({ ...p, holidays_are_paid: e.target.checked }))
                    }
                  />
                  Holidays are paid
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={payroll.weekly_offs_are_paid}
                    onChange={(e) =>
                      setPayroll((p) => ({ ...p, weekly_offs_are_paid: e.target.checked }))
                    }
                  />
                  Weekly offs are paid
                </label>
              </div>
              <div className="sm:col-span-2 border-t border-slate-100 pt-3">
                <p className="mb-2 text-sm font-medium text-slate-800">Statutory (optional)</p>
                <p className="mb-3 text-xs text-muted-foreground">
                  Enable only when your organization applies these under applicable law. Rates are
                  configurable — not hardcoded arbitrary percentages.
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={payroll.pf_enabled}
                  onChange={(e) => setPayroll((p) => ({ ...p, pf_enabled: e.target.checked }))}
                />
                Enable PF
              </label>
              <div>
                <Label>PF employee %</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={payroll.pf_employee_percent}
                  onChange={(e) =>
                    setPayroll((p) => ({ ...p, pf_employee_percent: e.target.value }))
                  }
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={payroll.esi_enabled}
                  onChange={(e) => setPayroll((p) => ({ ...p, esi_enabled: e.target.checked }))}
                />
                Enable ESI
              </label>
              <div>
                <Label>ESI employee %</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={payroll.esi_employee_percent}
                  onChange={(e) =>
                    setPayroll((p) => ({ ...p, esi_employee_percent: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label>ESI wage ceiling</Label>
                <Input
                  type="number"
                  value={payroll.esi_wage_ceiling}
                  onChange={(e) =>
                    setPayroll((p) => ({ ...p, esi_wage_ceiling: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label>Professional tax amount</Label>
                <Input
                  type="number"
                  value={payroll.professional_tax_amount}
                  onChange={(e) =>
                    setPayroll((p) => ({ ...p, professional_tax_amount: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label>Professional tax threshold</Label>
                <Input
                  type="number"
                  value={payroll.professional_tax_threshold}
                  onChange={(e) =>
                    setPayroll((p) => ({ ...p, professional_tax_threshold: e.target.value }))
                  }
                />
              </div>
            </CardContent>
            <CardFooter>
              <Button type="submit" loading={saving}>
                Save payroll settings
              </Button>
            </CardFooter>
          </Card>
        </form>
      ) : null}

      {tab === "smtp" ? (
        <form onSubmit={saveSmtp}>
          <Card>
            <CardHeader>
              <CardTitle>Email / SMTP</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                Used to email certificates and documents from Document Generator to the
                employee&apos;s email address. For Gmail, use an App Password with port 587.
              </div>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  checked={smtp.enabled}
                  onChange={(e) => setSmtp((s) => ({ ...s, enabled: e.target.checked }))}
                />
                Enable SMTP email sending
              </label>
              <div>
                <Label>SMTP host</Label>
                <Input
                  value={smtp.host}
                  onChange={(e) => setSmtp((s) => ({ ...s, host: e.target.value }))}
                  placeholder="smtp.gmail.com"
                  required
                />
              </div>
              <div>
                <Label>Port</Label>
                <Input
                  type="number"
                  value={smtp.port}
                  onChange={(e) => setSmtp((s) => ({ ...s, port: e.target.value }))}
                  placeholder="587"
                  required
                />
              </div>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  checked={smtp.secure}
                  onChange={(e) => setSmtp((s) => ({ ...s, secure: e.target.checked }))}
                />
                Use SSL/TLS (secure) — usually for port 465
              </label>
              <div>
                <Label>SMTP username</Label>
                <Input
                  value={smtp.user}
                  onChange={(e) => setSmtp((s) => ({ ...s, user: e.target.value }))}
                  placeholder="your-email@gmail.com"
                  autoComplete="off"
                />
              </div>
              <div>
                <Label>SMTP password {smtp.hasPassword ? "(saved — leave blank to keep)" : ""}</Label>
                <Input
                  type="password"
                  value={smtp.pass}
                  onChange={(e) => setSmtp((s) => ({ ...s, pass: e.target.value }))}
                  placeholder={smtp.hasPassword ? "••••••••" : "App password"}
                  autoComplete="new-password"
                />
              </div>
              <div>
                <Label>From name</Label>
                <Input
                  value={smtp.fromName}
                  onChange={(e) => setSmtp((s) => ({ ...s, fromName: e.target.value }))}
                  placeholder="HR Management"
                />
              </div>
              <div>
                <Label>From email</Label>
                <Input
                  type="email"
                  value={smtp.fromEmail}
                  onChange={(e) => setSmtp((s) => ({ ...s, fromEmail: e.target.value }))}
                  placeholder="hr@company.com"
                  required
                />
              </div>
            </CardContent>
            <CardFooter className="flex flex-wrap gap-2">
              <Button type="submit" loading={saving}>
                Save SMTP settings
              </Button>
              <Button
                type="button"
                variant="secondary"
                loading={smtpTesting}
                onClick={() => void testSmtp()}
              >
                Send test email
              </Button>
            </CardFooter>
          </Card>
        </form>
      ) : null}

      {tab === "googleDrive" ? (
        <form onSubmit={saveGoogleDrive} className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Google Drive Integration</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                <p className="font-medium text-slate-800">Workflow</p>
                <p className="mt-1">
                  1) Paste Google Drive folder link → 2) Save an API key <em>or</em> OAuth Client
                  ID/Secret → 3) Click <strong>Test Connection</strong> → 4) Sync Now (or wait for
                  auto-sync). On production, prefer <strong>Connect Drive</strong> (OAuth) if the
                  API key shows “List are blocked”. Files stay on Drive; HRMS stores only the link
                  and extracted fields.
                </p>
                {!drive.connected ? (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                    Not connected yet. Save an API key (AIza…) or OAuth Client ID/Secret, then{" "}
                    <strong>Test Connection</strong> or <strong>Connect Drive</strong>.
                  </p>
                ) : null}
                {drive.apiKeyOnly ? (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                    Connected via API key. Sync Now works when the key allows server calls. If you
                    see “DriveFiles.List are blocked” on production, either remove HTTP-referrer
                    restrictions on the key in Google Cloud Console, or Connect Drive (OAuth) with
                    this redirect URI:{" "}
                    <code className="break-all rounded bg-white/80 px-1">
                      {typeof window !== "undefined"
                        ? `${window.location.origin}/api/integrations/google-drive/oauth/callback`
                        : drive.redirectUri ||
                          "https://hrms.ekrocx.org/api/integrations/google-drive/oauth/callback"}
                    </code>
                  </p>
                ) : null}
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Sync status
                  </p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">
                    {drive.lastSyncStatus === "syncing"
                      ? "Syncing…"
                      : drive.lastSyncStatus === "success"
                        ? "Success"
                        : drive.lastSyncStatus === "error"
                          ? "Error"
                          : drive.ready
                            ? "Ready"
                            : "Not configured"}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {drive.oauthConnected
                      ? `Connected via OAuth${drive.connectedEmail ? ` · ${drive.connectedEmail}` : ""}`
                      : drive.hasApiKey || drive.connectionType === "api_key"
                        ? "Connected via API key"
                        : "Drive account not connected"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Last sync
                  </p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">
                    {drive.lastSyncAt ? formatDate(drive.lastSyncAt) : "Never"}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 line-clamp-2">
                    {drive.lastSyncMessage || "No sync has run yet."}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Imported resumes
                  </p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">
                    {drive.totalImported ?? drive.candidatesFromDrive ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {drive.pendingReview ?? 0} pending review · last run imported{" "}
                    {drive.lastSyncImported ?? 0}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Last run details
                  </p>
                  <p className="mt-1 text-sm text-slate-800">
                    Scanned {drive.lastSyncScanned ?? 0} · Skipped {drive.lastSyncSkipped ?? 0} ·
                    Dupes {drive.lastSyncDuplicates ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {(drive.lastSyncErrors?.length ?? 0) > 0
                      ? `${drive.lastSyncErrors!.length} error(s) below`
                      : "No errors on last sync"}
                  </p>
                </div>
              </div>

              {(drive.lastSyncErrors?.length ?? 0) > 0 ? (
                <div
                  className={`rounded-xl border p-4 ${
                    /blocked|not connected|API key|OAuth|403|401/i.test(
                      drive.lastSyncErrors!.map((e) => e.error).join(" ")
                    )
                      ? "border-red-200 bg-red-50"
                      : "border-amber-200 bg-amber-50"
                  }`}
                >
                  <p
                    className={`text-sm font-medium ${
                      /blocked|not connected|API key|OAuth|403|401/i.test(
                        drive.lastSyncErrors!.map((e) => e.error).join(" ")
                      )
                        ? "text-red-800"
                        : "text-amber-900"
                    }`}
                  >
                    {/blocked|not connected|API key|OAuth|403|401/i.test(
                      drive.lastSyncErrors!.map((e) => e.error).join(" ")
                    )
                      ? "Connection / sync errors"
                      : "Import warnings (connection OK — some files failed to parse)"}
                  </p>
                  <ul
                    className={`mt-2 max-h-40 space-y-1 overflow-y-auto text-xs ${
                      /blocked|not connected|API key|OAuth|403|401/i.test(
                        drive.lastSyncErrors!.map((e) => e.error).join(" ")
                      )
                        ? "text-red-700"
                        : "text-amber-800"
                    }`}
                  >
                    {drive.lastSyncErrors!.map((err, i) => (
                      <li key={`${err.fileId}-${i}`}>
                        <span className="font-medium">{err.fileName || "File"}:</span> {err.error}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={drive.enabled}
                    onChange={(e) => setDrive((d) => ({ ...d, enabled: e.target.checked }))}
                  />
                  Enable automatic Google Drive resume sync
                </label>

                <div className="sm:col-span-2">
                  <Label>Google Drive Folder Link *</Label>
                  <Input
                    value={drive.folderUrl || drive.folderId}
                    onChange={(e) =>
                      setDrive((d) => ({
                        ...d,
                        folderUrl: e.target.value,
                        folderId: e.target.value,
                      }))
                    }
                    placeholder="https://drive.google.com/drive/folders/…"
                    required
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Share the folder with the connected Google account (or make it accessible).
                  </p>
                </div>

                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={drive.autoSync}
                    onChange={(e) => setDrive((d) => ({ ...d, autoSync: e.target.checked }))}
                  />
                  Background auto-sync
                </label>
                <div>
                  <Label>Sync interval (minutes)</Label>
                  <Input
                    type="number"
                    min={5}
                    max={1440}
                    value={drive.syncIntervalMinutes}
                    onChange={(e) =>
                      setDrive((d) => ({ ...d, syncIntervalMinutes: e.target.value }))
                    }
                  />
                </div>

                <div className="sm:col-span-2 border-t border-slate-100 pt-4">
                  <p className="mb-3 text-sm font-medium text-slate-800">
                    Secure authentication (OAuth)
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label>OAuth Client ID</Label>
                      <Input
                        value={drive.clientId}
                        onChange={(e) => setDrive((d) => ({ ...d, clientId: e.target.value }))}
                        placeholder="123456789-xxxx.apps.googleusercontent.com"
                        autoComplete="off"
                      />
                      <p className="mt-1 text-xs text-slate-500">
                        Must end with <code>.apps.googleusercontent.com</code> — not an{" "}
                        <code>AIza…</code> API key.
                      </p>
                      {/^AIza/.test(drive.clientId.trim()) ? (
                        <p className="mt-1 text-xs text-amber-700">
                          This looks like a Google API key. Put it in the API key field below
                          (or Save — HRMS will auto-correct swapped fields).
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <Label>
                        Client Secret{" "}
                        {drive.hasClientSecret ? "(saved — leave blank to keep)" : ""}
                      </Label>
                      <Input
                        type="password"
                        value={drive.clientSecret}
                        onChange={(e) =>
                          setDrive((d) => ({ ...d, clientSecret: e.target.value }))
                        }
                        placeholder={drive.hasClientSecret ? "••••••••" : "GOCSPX-…"}
                        autoComplete="new-password"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Label>OAuth redirect URI</Label>
                      <Input
                        value={drive.redirectUri}
                        onChange={(e) =>
                          setDrive((d) => ({ ...d, redirectUri: e.target.value }))
                        }
                        placeholder="https://hrms.ekrocx.org/api/integrations/google-drive/oauth/callback"
                      />
                      <p className="mt-1 text-xs text-slate-500">
                        Must match an Authorized redirect URI in Google Cloud Console (OAuth client).
                        For production use{" "}
                        <code className="rounded bg-slate-100 px-1">
                          https://hrms.ekrocx.org/api/integrations/google-drive/oauth/callback
                        </code>
                        .
                      </p>
                      {/localhost/i.test(drive.redirectUri) &&
                      typeof window !== "undefined" &&
                      !/localhost/i.test(window.location.hostname) ? (
                        <p className="mt-1 text-xs text-rose-700">
                          Redirect URI still points to localhost while you are on a live host.
                          Update it to this site’s callback URL, Save, then Connect Google Drive.
                        </p>
                      ) : null}
                    </div>
                    <div className="sm:col-span-2">
                      <Label>
                        API key {drive.hasApiKey ? "(saved — leave blank to keep)" : "(optional)"}
                      </Label>
                      <Input
                        type="password"
                        value={drive.apiKey}
                        onChange={(e) => setDrive((d) => ({ ...d, apiKey: e.target.value }))}
                        placeholder={drive.hasApiKey ? "••••••••" : "AIza…"}
                        autoComplete="new-password"
                      />
                      <p className="mt-1 text-xs text-slate-500">
                        Starts with <code>AIza</code>. Enough for Sync Now when the key has no
                        HTTP-referrer restriction. On production “List are blocked”, use OAuth
                        Connect instead (or loosen key restrictions in Google Cloud).
                      </p>
                      {/\.apps\.googleusercontent\.com$/i.test(drive.apiKey.trim()) ? (
                        <p className="mt-1 text-xs text-amber-700">
                          This looks like an OAuth Client ID. Put it in the OAuth Client ID field
                          above.
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    For sync when the HRMS browser is closed, schedule{" "}
                    <code className="rounded bg-slate-100 px-1">npm run drive:sync</code> in
                    Windows Task Scheduler (or call{" "}
                    <code className="rounded bg-slate-100 px-1">/api/cron/google-drive-sync</code>
                    ).
                  </p>
                </div>
              </div>
            </CardContent>
            <CardFooter className="flex flex-wrap gap-2">
              <Button type="submit" loading={saving}>
                Save
              </Button>
              <Button
                type="button"
                variant="secondary"
                loading={driveTesting}
                onClick={() => void testDriveConnection()}
              >
                Test Connection
              </Button>
              <Button
                type="button"
                variant="secondary"
                loading={driveConnecting}
                onClick={() => void connectGoogleDrive()}
              >
                Connect Drive
              </Button>
              <Button
                type="button"
                loading={driveSyncing}
                onClick={() => void runDriveSync()}
              >
                Sync Now
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void refreshDriveStats()}
              >
                Refresh status
              </Button>
              {drive.oauthConnected ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={saving}
                  onClick={() => void disconnectGoogleDrive()}
                >
                  Disconnect OAuth
                </Button>
              ) : null}
              <a
                href="/resumes?status=PENDING_REVIEW"
                className="inline-flex h-10 items-center rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Open Resume Management
              </a>
            </CardFooter>
          </Card>
        </form>
      ) : null}
        </>
      ) : null}
    </div>
  );
}
