"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Cloud, FileUp, Plus, RefreshCw, UserPlus } from "lucide-react";
import { ApiError, fetchJson } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { useSession } from "@/hooks/use-session";
import { formatDate } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Technology = {
  id: number;
  name: string;
  _count?: { candidates: number };
};

type CandidateForm = {
  fullName: string;
  email: string;
  phone: string;
  primaryTechnologyId: string;
  secondaryTechnologyIds: number[];
  additionalSkills: string;
  totalExperience: string;
  education: string;
  currentCompany: string;
  currentDesignation: string;
  currentLocation: string;
  noticePeriodDays: string;
  currentSalary: string;
  expectedSalary: string;
  applicationSource: string;
  hrRemarks: string;
};

const emptyForm = (): CandidateForm => ({
  fullName: "",
  email: "",
  phone: "",
  primaryTechnologyId: "",
  secondaryTechnologyIds: [],
  additionalSkills: "",
  totalExperience: "",
  education: "",
  currentCompany: "",
  currentDesignation: "",
  currentLocation: "",
  noticePeriodDays: "",
  currentSalary: "",
  expectedSalary: "",
  applicationSource: "",
  hrRemarks: "",
});

type EntryMode = "upload" | "drive" | "manual";

type DriveMeta = {
  fileId: string;
  fileName: string;
  mimeType: string;
  webViewLink: string;
};

export default function ResumesPage() {
  const { user } = useSession();
  const canManage = user?.role === "SUPER_ADMIN" || user?.role === "HR_MANAGER";

  const [technologies, setTechnologies] = useState<Technology[]>([]);
  const [technologyId, setTechnologyId] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [items, setItems] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [approving, setApproving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [entryMode, setEntryMode] = useState<EntryMode>("upload");
  const [form, setForm] = useState<CandidateForm>(emptyForm);
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [driveUrl, setDriveUrl] = useState("");
  const [driveMeta, setDriveMeta] = useState<DriveMeta | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [parseWarning, setParseWarning] = useState<string | null>(null);
  const [matchedTechs, setMatchedTechs] = useState<string[]>([]);
  const [driveReady, setDriveReady] = useState<boolean | null>(null);
  const [driveConnected, setDriveConnected] = useState(false);

  const techName = (id: number) => technologies.find((t) => t.id === id)?.name || "";

  function candidatesQuery(pageNum = page) {
    const params = new URLSearchParams({
      page: String(pageNum),
      pageSize: String(pageSize),
      lite: "1",
    });
    if (technologyId) params.set("technologyId", technologyId);
    if (statusFilter) params.set("status", statusFilter);
    return `/api/candidates?${params}`;
  }

  const loadList = useCallback(async (pageNum = page) => {
    setLoading(true);
    try {
      const data = await fetchJson<{
        items: any[];
        pagination?: { total?: number };
        total?: number;
      }>(candidatesQuery(pageNum), {
        cacheTtlMs: LIST_CACHE_TTL_MS,
      });
      const list = data.items || [];
      setItems(list);
      setTotal(data.pagination?.total ?? data.total ?? list.length);
      setSelectedIds((prev) => prev.filter((id) => list.some((c) => c.id === id)));
    } catch {
      setItems([]);
      setTotal(0);
      setSelectedIds([]);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, technologyId, statusFilter]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      fetchJson<Technology[]>("/api/technologies?counts=1", {
        cacheTtlMs: REF_CACHE_TTL_MS,
      }).catch(() => [] as Technology[]),
      fetchJson<{
        items: any[];
        pagination?: { total?: number };
        total?: number;
      }>(candidatesQuery(page), {
        cacheTtlMs: LIST_CACHE_TTL_MS,
      }).catch(() => ({ items: [] as any[] } as { items: any[]; pagination?: { total?: number }; total?: number })),
    ]).then(([techs, candidates]) => {
      if (cancelled) return;
      setTechnologies(techs);
      const list = candidates.items || [];
      setItems(list);
      setTotal(candidates.pagination?.total ?? candidates.total ?? list.length);
      setSelectedIds((prev) => prev.filter((id) => list.some((c) => c.id === id)));
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [technologyId, statusFilter, page]);

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("status");
    if (fromUrl) {
      setPage(1);
      setStatusFilter(fromUrl);
    }
  }, []);

  // Drive connection status + background folder sync when due (non-blocking).
  useEffect(() => {
    if (!canManage) return;
    void fetchJson<{ ready?: boolean; connected?: boolean }>("/api/settings/google-drive", {
      cacheTtlMs: REF_CACHE_TTL_MS,
    })
      .then((cfg) => {
        setDriveReady(Boolean(cfg.ready));
        setDriveConnected(Boolean(cfg.connected));
      })
      .catch(() => {
        setDriveReady(false);
        setDriveConnected(false);
      });

    void fetchJson<{ scanned: number; imported: number }>("/api/integrations/google-drive/sync", {
      method: "POST",
      body: JSON.stringify({}),
    })
      .then((r) => {
        if (r.imported > 0) {
          setMessage(`Google Drive sync imported ${r.imported} candidate(s) for review.`);
          void loadList();
        }
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage]);

  function resetModal() {
    setForm(emptyForm());
    setResumeFile(null);
    setDriveUrl("");
    setDriveMeta(null);
    setEntryMode("upload");
    setError(null);
    setParseWarning(null);
    setMatchedTechs([]);
    setParsing(false);
    setSaving(false);
  }

  function applyExtracted(
    ex: Record<string, unknown>,
    opts?: { applicationSource?: string; warning?: string | null }
  ) {
    const primaryId =
      ex.primaryTechnologyId != null ? String(ex.primaryTechnologyId as number) : "";
    const secondary = Array.isArray(ex.technologyIds)
      ? (ex.technologyIds as number[]).filter((id) => String(id) !== primaryId)
      : [];

    setForm((f) => ({
      ...f,
      fullName: (ex.fullName as string) || f.fullName,
      email: (ex.email as string) || f.email,
      phone: (ex.phone as string) || f.phone,
      primaryTechnologyId: primaryId || f.primaryTechnologyId,
      secondaryTechnologyIds: secondary.length ? secondary : f.secondaryTechnologyIds,
      additionalSkills: (ex.additionalSkills as string) || f.additionalSkills,
      totalExperience:
        ex.totalExperience != null ? String(ex.totalExperience) : f.totalExperience,
      education: (ex.education as string) || f.education,
      currentCompany: (ex.currentCompany as string) || f.currentCompany,
      currentDesignation: (ex.currentDesignation as string) || f.currentDesignation,
      currentLocation: (ex.currentLocation as string) || f.currentLocation,
      noticePeriodDays:
        ex.noticePeriodDays != null ? String(ex.noticePeriodDays) : f.noticePeriodDays,
      currentSalary: ex.currentSalary != null ? String(ex.currentSalary) : f.currentSalary,
      expectedSalary:
        ex.expectedSalary != null ? String(ex.expectedSalary) : f.expectedSalary,
      applicationSource: f.applicationSource || opts?.applicationSource || "",
    }));
    setMatchedTechs(
      Array.isArray(ex.matchedTechnologyNames) ? (ex.matchedTechnologyNames as string[]) : []
    );
    if (opts?.warning) setParseWarning(opts.warning);
  }

  function openModal() {
    resetModal();
    setMessage(null);
    setOpen(true);
  }

  function toggleSecondary(id: number) {
    setForm((f) => {
      const has = f.secondaryTechnologyIds.includes(id);
      return {
        ...f,
        secondaryTechnologyIds: has
          ? f.secondaryTechnologyIds.filter((x) => x !== id)
          : [...f.secondaryTechnologyIds, id],
      };
    });
  }

  async function parseResume(file: File) {
    setParsing(true);
    setError(null);
    setParseWarning(null);
    setMatchedTechs([]);
    try {
      const data = new FormData();
      data.append("file", file);
      const result = await fetchJson<{
        extracted: Record<string, unknown>;
        warning?: string | null;
      }>("/api/candidates/parse-resume", {
        method: "POST",
        body: data,
      });
      applyExtracted(result.extracted || {}, {
        applicationSource: "Resume Upload",
        warning: result.warning,
      });
      setMessage("Resume parsed. Review and edit the form before saving.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to extract resume details");
      setResumeFile(null);
    } finally {
      setParsing(false);
    }
  }

  async function fetchFromDrive() {
    if (!driveUrl.trim()) {
      setError("Paste a Google Drive resume link first");
      return;
    }
    setParsing(true);
    setError(null);
    setParseWarning(null);
    setMatchedTechs([]);
    setDriveMeta(null);
    try {
      const result = await fetchJson<{
        extracted: Record<string, unknown>;
        warning?: string | null;
        drive: DriveMeta;
      }>("/api/candidates/parse-drive", {
        method: "POST",
        body: JSON.stringify({ driveUrl: driveUrl.trim() }),
      });
      setDriveMeta(result.drive);
      applyExtracted(result.extracted || {}, {
        applicationSource: "Google Drive",
        warning: result.warning,
      });
      setMessage(
        "Resume fetched from Google Drive (not stored on server). Review and edit before saving."
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to fetch Google Drive resume");
      setDriveMeta(null);
    } finally {
      setParsing(false);
    }
  }

  async function syncDriveFolder() {
    setSyncing(true);
    setError(null);
    setMessage(null);
    try {
      const result = await fetchJson<{
        scanned: number;
        imported: number;
        skipped: number;
        duplicates: number;
        errors: Array<{ fileName: string; error: string }>;
      }>("/api/integrations/google-drive/sync", {
        method: "POST",
        body: JSON.stringify({ force: true }),
      });
      const errorHint =
        result.errors.length > 0
          ? ` First error: ${result.errors[0].fileName ? `${result.errors[0].fileName} — ` : ""}${result.errors[0].error}`
          : "";
      setMessage(
        `Drive sync: ${result.imported} imported, ${result.skipped} already synced, ${result.duplicates} email/phone duplicates, ${result.errors.length} errors (${result.scanned} files scanned).${errorHint}`
      );
      if (result.imported > 0 || result.scanned > 0) {
        setStatusFilter("PENDING_REVIEW");
        await loadList();
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Google Drive sync failed";
      setError(
        /not connected|not configured|folder/i.test(msg)
          ? `${msg} Go to Settings → Google Drive Integration to connect and set the folder link.`
          : msg
      );
    } finally {
      setSyncing(false);
    }
  }

  const pendingOnPage = useMemo(
    () => items.filter((c) => c.status === "PENDING_REVIEW"),
    [items]
  );
  const selectedPending = useMemo(
    () => selectedIds.filter((id) => pendingOnPage.some((c) => c.id === id)),
    [selectedIds, pendingOnPage]
  );

  function toggleOne(id: number) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleAllPending() {
    if (
      pendingOnPage.length > 0 &&
      pendingOnPage.every((c) => selectedIds.includes(c.id))
    ) {
      setSelectedIds((prev) =>
        prev.filter((id) => !pendingOnPage.some((c) => c.id === id))
      );
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const c of pendingOnPage) next.add(c.id);
        return Array.from(next);
      });
    }
  }

  async function approveCandidate(id: number) {
    try {
      await fetchJson(`/api/candidates/${id}`, {
        method: "PUT",
        body: JSON.stringify({ status: "RESUME_RECEIVED" }),
      });
      setMessage("Candidate approved (moved to Resume Received).");
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      await loadList();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Approve failed");
    }
  }

  async function approveSelected() {
    const ids = selectedPending.length ? selectedPending : selectedIds;
    if (!ids.length) {
      setError("Select at least one Pending Review resume to approve.");
      return;
    }
    setApproving(true);
    setError(null);
    setMessage(null);
    try {
      const result = await fetchJson<{
        approvedCount: number;
        skippedCount: number;
      }>("/api/candidates/bulk-approve", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      setSelectedIds([]);
      setMessage(
        `Approved ${result.approvedCount} resume(s)${
          result.skippedCount ? ` · ${result.skippedCount} skipped` : ""
        }.`
      );
      await loadList();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Bulk approve failed");
    } finally {
      setApproving(false);
    }
  }

  async function onResumeSelected(file: File | null) {
    if (!file) {
      setResumeFile(null);
      return;
    }
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (!["pdf", "doc", "docx"].includes(ext)) {
      setError("Unsupported file. Upload PDF, DOC, or DOCX.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError("Resume must be under 8MB");
      return;
    }
    setResumeFile(file);
    setError(null);
    if (entryMode === "upload") {
      await parseResume(file);
    }
  }

  async function saveCandidate(e: FormEvent) {
    e.preventDefault();
    if (!form.fullName.trim() || !form.email.trim()) {
      setError("Full name and email are required");
      return;
    }
    if (entryMode === "drive" && !driveMeta?.fileId) {
      setError("Click Fetch & Auto-Fill to read the Google Drive resume before saving");
      return;
    }
    if (entryMode === "upload" && !resumeFile) {
      setError("Please upload a resume file");
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const primaryId = form.primaryTechnologyId ? Number(form.primaryTechnologyId) : null;
      const secondaryIds = form.secondaryTechnologyIds.filter((id) => id !== primaryId);
      const created = await fetchJson<{ id: number }>("/api/candidates", {
        method: "POST",
        body: JSON.stringify({
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim() || null,
          primaryTechnologyId: primaryId,
          technologyIds: secondaryIds,
          additionalSkills: form.additionalSkills.trim() || null,
          totalExperience: form.totalExperience ? Number(form.totalExperience) : null,
          education: form.education.trim() || null,
          currentCompany: form.currentCompany.trim() || null,
          currentDesignation: form.currentDesignation.trim() || null,
          currentLocation: form.currentLocation.trim() || null,
          noticePeriodDays: form.noticePeriodDays ? Number(form.noticePeriodDays) : null,
          currentSalary: form.currentSalary ? Number(form.currentSalary) : null,
          expectedSalary: form.expectedSalary ? Number(form.expectedSalary) : null,
          applicationSource:
            form.applicationSource.trim() ||
            (entryMode === "drive"
              ? "Google Drive"
              : resumeFile
                ? "Resume Upload"
                : "Manual Entry"),
          hrRemarks: form.hrRemarks.trim() || null,
          status: "RESUME_RECEIVED",
          googleDriveFileId: driveMeta?.fileId || null,
          googleDriveUrl: driveMeta?.webViewLink || (entryMode === "drive" ? driveUrl.trim() : null),
          googleDriveFileName: driveMeta?.fileName || null,
        }),
      });

      // Drive mode: never upload binary — link already saved on candidate.
      if (resumeFile && entryMode !== "drive") {
        const fd = new FormData();
        fd.append("file", resumeFile);
        await fetchJson(`/api/candidates/${created.id}/resume`, {
          method: "POST",
          body: fd,
        });
      }

      setOpen(false);
      resetModal();
      setMessage("Candidate saved successfully");
      await loadList();
      const techs = await fetchJson<Technology[]>("/api/technologies?counts=1").catch(() => null);
      if (techs) setTechnologies(techs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save candidate");
    } finally {
      setSaving(false);
    }
  }

  const secondaryOptions = useMemo(
    () => technologies.filter((t) => String(t.id) !== form.primaryTechnologyId),
    [technologies, form.primaryTechnologyId]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Resumes</h1>
          <p className="text-sm text-muted-foreground">
            Browse by technology · upload, Google Drive, or manual entry
          </p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              loading={syncing}
              onClick={() => void syncDriveFolder()}
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Sync Drive Folder
            </Button>
            <Button type="button" onClick={openModal}>
              <Plus className="mr-2 h-4 w-4" />
              Add Candidate
            </Button>
          </div>
        ) : null}
      </div>

      {error && !open ? <Alert variant="error">{error}</Alert> : null}
      {message && !open ? <Alert>{message}</Alert> : null}
      {canManage && driveReady === false ? (
        <Alert variant="warning">
          Google Drive folder sync is not ready
          {driveConnected ? "" : " (account not connected)"}. Configure and connect under{" "}
          <Link href="/settings?tab=googleDrive" className="font-medium underline">
            Settings → Google Drive Integration
          </Link>
          , then click Sync Drive Folder again.
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {technologies.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setPage(1);
              setTechnologyId(String(t.id) === technologyId ? "" : String(t.id));
            }}
            className={`rounded-xl border p-4 text-left transition ${
              technologyId === String(t.id)
                ? "border-primary bg-primary/5"
                : "border-slate-200 bg-white hover:border-slate-300"
            }`}
          >
            <div className="font-medium text-slate-900">{t.name}</div>
            <div className="text-xs text-muted-foreground">
              {t._count?.candidates ?? 0} candidates
            </div>
          </button>
        ))}
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Candidate resumes</CardTitle>
            {canManage && selectedPending.length > 0 ? (
              <p className="mt-1 text-xs text-slate-500">
                {selectedPending.length} pending selected
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {canManage && selectedPending.length > 0 ? (
            <Button
              type="button"
              size="sm"
              loading={approving}
              onClick={() => void approveSelected()}
            >
              Approve selected ({selectedPending.length})
            </Button>
          ) : null}
          <Select
            className="max-w-xs"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setSelectedIds([]);
              setStatusFilter(e.target.value);
            }}
          >
            <option value="">All statuses</option>
            <option value="PENDING_REVIEW">Pending Review</option>
            <option value="RESUME_RECEIVED">Resume Received</option>
            <option value="SCREENING">Screening</option>
            <option value="SHORTLISTED">Shortlisted</option>
            <option value="REJECTED">Rejected</option>
          </Select>
          <Select
            className="max-w-xs"
            value={technologyId}
            onChange={(e) => {
              setPage(1);
              setSelectedIds([]);
              setTechnologyId(e.target.value);
            }}
          >
            <option value="">All technologies</option>
            {technologies.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Spinner />
          ) : items.length === 0 ? (
            <EmptyState
              title="No resumes found"
              description={
                canManage
                  ? "Click Add Candidate to upload a resume or enter details manually."
                  : undefined
              }
              action={
                canManage ? (
                  <Button size="sm" onClick={openModal}>
                    Add Candidate
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {canManage ? (
                    <TableHead className="w-10">
                      <input
                        type="checkbox"
                        checked={
                          pendingOnPage.length > 0 &&
                          pendingOnPage.every((c) => selectedIds.includes(c.id))
                        }
                        disabled={pendingOnPage.length === 0}
                        onChange={toggleAllPending}
                        aria-label="Select all pending resumes on this page"
                        title={
                          pendingOnPage.length
                            ? "Select all Pending Review on this page"
                            : "No Pending Review rows on this page"
                        }
                      />
                    </TableHead>
                  ) : null}
                  <TableHead>Candidate</TableHead>
                  <TableHead>Technology</TableHead>
                  <TableHead>Resume</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Applied</TableHead>
                  {canManage ? <TableHead className="text-right">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((c) => (
                  <TableRow key={c.id}>
                    {canManage ? (
                      <TableCell>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(c.id)}
                          disabled={c.status !== "PENDING_REVIEW"}
                          onChange={() => toggleOne(c.id)}
                          aria-label={`Select ${c.fullName}`}
                          title={
                            c.status === "PENDING_REVIEW"
                              ? "Select for bulk approve"
                              : "Only Pending Review can be bulk-approved"
                          }
                        />
                      </TableCell>
                    ) : null}
                    <TableCell>
                      <Link
                        href={`/recruitment/${c.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {c.fullName}
                      </Link>
                      <div className="text-xs text-muted-foreground">{c.email}</div>
                    </TableCell>
                    <TableCell>
                      {c.technologies?.map((t: any) => t.technology.name).join(", ") || "—"}
                    </TableCell>
                    <TableCell>
                      {c.googleDriveUrl || c.resumes?.[0]?.googleDriveUrl ? (
                        <a
                          href={c.googleDriveUrl || c.resumes?.[0]?.googleDriveUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sm text-primary hover:underline"
                        >
                          Google Drive
                        </a>
                      ) : (
                        c.resumes?.[0]?.fileName || "No file"
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge>{String(c.status || "").replaceAll("_", " ")}</Badge>
                    </TableCell>
                    <TableCell>{formatDate(c.applicationDate || c.createdAt)}</TableCell>
                    {canManage ? (
                      <TableCell className="text-right">
                        {c.status === "PENDING_REVIEW" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => void approveCandidate(c.id)}
                          >
                            Approve
                          </Button>
                        ) : (
                          <Link
                            href={`/recruitment/${c.id}`}
                            className="text-sm text-primary hover:underline"
                          >
                            View
                          </Link>
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {!loading && total > 0 ? (
            <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
          ) : null}
        </CardContent>
      </Card>

      <Modal
        open={open}
        onClose={() => {
          if (!parsing && !saving) {
            setOpen(false);
            resetModal();
          }
        }}
        title="Add Candidate"
        description="Upload, fetch from Google Drive, or enter details manually. Review before saving."
        size="xl"
      >
        <form onSubmit={saveCandidate} className="space-y-5">
          {error ? <Alert variant="error">{error}</Alert> : null}
          {parseWarning ? <Alert variant="warning">{parseWarning}</Alert> : null}
          {message && open ? <Alert>{message}</Alert> : null}

          <div className="grid gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                setEntryMode("upload");
                setDriveMeta(null);
                setError(null);
              }}
              className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                entryMode === "upload"
                  ? "border-primary bg-primary/5"
                  : "border-slate-200 hover:border-slate-300"
              }`}
            >
              <FileUp className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <div>
                <div className="text-sm font-semibold text-slate-900">Upload Resume</div>
                <p className="mt-0.5 text-xs text-muted-foreground">PDF / DOC / DOCX auto-fill</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryMode("drive");
                setResumeFile(null);
                setError(null);
                setParseWarning(null);
              }}
              className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                entryMode === "drive"
                  ? "border-primary bg-primary/5"
                  : "border-slate-200 hover:border-slate-300"
              }`}
            >
              <Cloud className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <div>
                <div className="text-sm font-semibold text-slate-900">Fetch from Google Drive</div>
                <p className="mt-0.5 text-xs text-muted-foreground">Paste link · no local storage</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryMode("manual");
                setDriveMeta(null);
                setError(null);
                setParseWarning(null);
              }}
              className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                entryMode === "manual"
                  ? "border-primary bg-primary/5"
                  : "border-slate-200 hover:border-slate-300"
              }`}
            >
              <UserPlus className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <div>
                <div className="text-sm font-semibold text-slate-900">Add Manually</div>
                <p className="mt-0.5 text-xs text-muted-foreground">Enter details yourself</p>
              </div>
            </button>
          </div>

          {entryMode === "drive" ? (
            <div className="space-y-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-4">
              <Label htmlFor="drive-url">Google Drive resume link *</Label>
              <Input
                id="drive-url"
                value={driveUrl}
                onChange={(e) => setDriveUrl(e.target.value)}
                placeholder="https://drive.google.com/file/d/…/view"
                disabled={parsing || saving}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  disabled={parsing || saving || !driveUrl.trim()}
                  loading={parsing}
                  onClick={() => void fetchFromDrive()}
                >
                  Fetch &amp; Auto-Fill
                </Button>
                <p className="text-xs text-muted-foreground">
                  File is read in memory only — only the Drive link is saved.
                </p>
              </div>
              {driveMeta ? (
                <p className="text-xs text-slate-600">
                  Linked: {driveMeta.fileName} ·{" "}
                  <a
                    href={driveMeta.webViewLink}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary hover:underline"
                  >
                    Open in Drive
                  </a>
                </p>
              ) : null}
              {matchedTechs.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Auto-categorized technologies: {matchedTechs.join(", ")}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-4">
              <Label htmlFor="resume-file">
                {entryMode === "upload" ? "Resume file *" : "Resume file (optional)"}
              </Label>
              <Input
                id="resume-file"
                type="file"
                accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                disabled={parsing || saving}
                onChange={(e) => void onResumeSelected(e.target.files?.[0] || null)}
              />
              {resumeFile ? (
                <p className="text-xs text-slate-600">
                  Selected: {resumeFile.name} ({Math.round(resumeFile.size / 1024)} KB)
                </p>
              ) : null}
              {parsing ? (
                <div className="flex items-center gap-2 text-sm text-primary">
                  <Spinner size="sm" />
                  Extracting candidate details from resume…
                </div>
              ) : null}
              {matchedTechs.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Auto-categorized technologies: {matchedTechs.join(", ")}
                </p>
              ) : null}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label>Full name *</Label>
              <Input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                disabled={parsing}
              />
            </div>
            <div className="space-y-2">
              <Label>Email *</Label>
              <Input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                disabled={parsing}
              />
            </div>
            <div className="space-y-2">
              <Label>Phone</Label>
              <Input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                disabled={parsing}
              />
            </div>
            <div className="space-y-2">
              <Label>Primary technology</Label>
              <Select
                value={form.primaryTechnologyId}
                disabled={parsing}
                onChange={(e) => {
                  const next = e.target.value;
                  setForm((f) => ({
                    ...f,
                    primaryTechnologyId: next,
                    secondaryTechnologyIds: next
                      ? f.secondaryTechnologyIds.filter((id) => id !== Number(next))
                      : f.secondaryTechnologyIds,
                  }));
                }}
              >
                <option value="">Select</option>
                {technologies.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Total experience (years)</Label>
              <Input
                type="number"
                step="0.1"
                min="0"
                value={form.totalExperience}
                onChange={(e) => setForm({ ...form, totalExperience: e.target.value })}
                disabled={parsing}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Secondary technologies</Label>
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3">
                {secondaryOptions.length === 0 ? (
                  <p className="text-xs text-slate-500">No other technologies available.</p>
                ) : (
                  secondaryOptions.map((t) => {
                    const checked = form.secondaryTechnologyIds.includes(t.id);
                    return (
                      <label
                        key={t.id}
                        className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-slate-300 text-primary"
                          checked={checked}
                          disabled={parsing}
                          onChange={() => toggleSecondary(t.id)}
                        />
                        <span>{t.name}</span>
                      </label>
                    );
                  })
                )}
              </div>
              {form.secondaryTechnologyIds.length > 0 ? (
                <p className="text-xs text-slate-500">
                  Selected:{" "}
                  {form.secondaryTechnologyIds
                    .map((id) => techName(id))
                    .filter(Boolean)
                    .join(", ")}
                </p>
              ) : null}
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Skills / technologies (text)</Label>
              <Input
                value={form.additionalSkills}
                onChange={(e) => setForm({ ...form, additionalSkills: e.target.value })}
                placeholder="Comma-separated skills"
                disabled={parsing}
              />
            </div>
            <div className="space-y-2">
              <Label>Current company</Label>
              <Input
                value={form.currentCompany}
                onChange={(e) => setForm({ ...form, currentCompany: e.target.value })}
                disabled={parsing}
              />
            </div>
            <div className="space-y-2">
              <Label>Current designation</Label>
              <Input
                value={form.currentDesignation}
                onChange={(e) => setForm({ ...form, currentDesignation: e.target.value })}
                disabled={parsing}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Education</Label>
              <textarea
                className="min-h-[72px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                value={form.education}
                onChange={(e) => setForm({ ...form, education: e.target.value })}
                disabled={parsing}
                placeholder="Degrees, institutes, years"
              />
            </div>
            <div className="space-y-2">
              <Label>Current location</Label>
              <Input
                value={form.currentLocation}
                onChange={(e) => setForm({ ...form, currentLocation: e.target.value })}
                disabled={parsing}
              />
            </div>
            <div className="space-y-2">
              <Label>Notice period (days)</Label>
              <Input
                type="number"
                min="0"
                value={form.noticePeriodDays}
                onChange={(e) => setForm({ ...form, noticePeriodDays: e.target.value })}
                disabled={parsing}
              />
            </div>
            <div className="space-y-2">
              <Label>Current salary (₹)</Label>
              <Input
                type="number"
                min="0"
                value={form.currentSalary}
                onChange={(e) => setForm({ ...form, currentSalary: e.target.value })}
                disabled={parsing}
              />
            </div>
            <div className="space-y-2">
              <Label>Expected salary (₹)</Label>
              <Input
                type="number"
                min="0"
                value={form.expectedSalary}
                onChange={(e) => setForm({ ...form, expectedSalary: e.target.value })}
                disabled={parsing}
              />
            </div>
            <div className="space-y-2">
              <Label>Application source</Label>
              <Input
                value={form.applicationSource}
                onChange={(e) => setForm({ ...form, applicationSource: e.target.value })}
                disabled={parsing}
                placeholder="Naukri / LinkedIn / Referral / Resume Upload"
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>HR remarks</Label>
              <Input
                value={form.hrRemarks}
                onChange={(e) => setForm({ ...form, hrRemarks: e.target.value })}
                disabled={parsing}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <Button
              type="button"
              variant="secondary"
              disabled={parsing || saving}
              onClick={() => {
                setOpen(false);
                resetModal();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={parsing || saving} loading={saving}>
              Save Candidate
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
