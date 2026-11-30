"use client";

import { FormEvent, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Download, Eye, FileText, Mail, Pencil, Trash2, Upload } from "lucide-react";
import { fetchJson, fetchBlob, peekCachedJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Modal } from "@/components/ui/modal";
import { formatDate } from "@/lib/utils";

type JobOpening = {
  id: number;
  title: string;
  location?: string | null;
};

type Technology = { id: number; name: string };

type EditForm = {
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

function emptyEditForm(): EditForm {
  return {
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
  };
}

function formFromCandidate(c: any): EditForm {
  const primaryId = c.primaryTechnologyId ? String(c.primaryTechnologyId) : "";
  const secondary = (c.technologies || [])
    .map((t: any) => t.technology?.id)
    .filter((tid: number) => tid && String(tid) !== primaryId);
  return {
    fullName: c.fullName || "",
    email: c.email || "",
    phone: c.phone || "",
    primaryTechnologyId: primaryId,
    secondaryTechnologyIds: secondary,
    additionalSkills: c.additionalSkills || "",
    totalExperience: c.totalExperience != null ? String(c.totalExperience) : "",
    education: c.education || "",
    currentCompany: c.currentCompany || "",
    currentDesignation: c.currentDesignation || "",
    currentLocation: c.currentLocation || "",
    noticePeriodDays: c.noticePeriodDays != null ? String(c.noticePeriodDays) : "",
    currentSalary: c.currentSalary != null ? String(c.currentSalary) : "",
    expectedSalary: c.expectedSalary != null ? String(c.expectedSalary) : "",
    applicationSource: c.applicationSource || "",
    hrRemarks: c.hrRemarks || "",
  };
}

export default function CandidateDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = String(params.id);
  const [candidate, setCandidate] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [interview, setInterview] = useState({ scheduledAt: "", mode: "Online", notes: "" });
  const [message, setMessage] = useState<string | null>(null);
  const [mailOpen, setMailOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editForm, setEditForm] = useState<EditForm>(emptyEditForm);
  const [technologies, setTechnologies] = useState<Technology[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [jobOpenings, setJobOpenings] = useState<JobOpening[]>([]);
  const [selectedJobId, setSelectedJobId] = useState("");
  const [customMessage, setCustomMessage] = useState("");
  const [sending, setSending] = useState(false);

  async function load() {
    const url = `/api/candidates/${id}`;
    const cached = peekCachedJson<any>(url);
    if (cached) {
      setCandidate(cached);
      setStatus(cached.status);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const data = await fetchJson<any>(url, { cacheTtlMs: LIST_CACHE_TTL_MS });
      setCandidate(data);
      setStatus(data.status);
    } catch (err) {
      if (!cached) {
        setError(err instanceof ApiError ? err.message : "Failed to load");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    void fetchJson<{ items: JobOpening[] }>("/api/job-openings?status=OPEN", {
      cacheTtlMs: LIST_CACHE_TTL_MS,
    })
      .then((data) => {
        setJobOpenings(data.items || []);
        if (data.items?.[0]) setSelectedJobId(String(data.items[0].id));
      })
      .catch(() => setJobOpenings([]));
    void fetchJson<Technology[]>("/api/technologies", { cacheTtlMs: REF_CACHE_TTL_MS })
      .then((data) => setTechnologies(Array.isArray(data) ? data : []))
      .catch(() => setTechnologies([]));
  }, [id]);

  function openEdit() {
    if (!candidate) return;
    setEditForm(formFromCandidate(candidate));
    setError(null);
    setEditOpen(true);
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const primaryId = editForm.primaryTechnologyId
        ? Number(editForm.primaryTechnologyId)
        : null;
      const technologyIds = [
        ...(primaryId ? [primaryId] : []),
        ...editForm.secondaryTechnologyIds.filter((tid) => tid !== primaryId),
      ];
      await fetchJson(`/api/candidates/${id}`, {
        method: "PUT",
        body: JSON.stringify({
          fullName: editForm.fullName.trim(),
          email: editForm.email.trim(),
          phone: editForm.phone.trim() || null,
          primaryTechnologyId: primaryId,
          technologyIds,
          additionalSkills: editForm.additionalSkills.trim() || null,
          totalExperience: editForm.totalExperience
            ? Number(editForm.totalExperience)
            : null,
          education: editForm.education.trim() || null,
          currentCompany: editForm.currentCompany.trim() || null,
          currentDesignation: editForm.currentDesignation.trim() || null,
          currentLocation: editForm.currentLocation.trim() || null,
          noticePeriodDays: editForm.noticePeriodDays
            ? Number(editForm.noticePeriodDays)
            : null,
          currentSalary: editForm.currentSalary ? Number(editForm.currentSalary) : null,
          expectedSalary: editForm.expectedSalary ? Number(editForm.expectedSalary) : null,
          applicationSource: editForm.applicationSource.trim() || null,
          hrRemarks: editForm.hrRemarks.trim() || null,
        }),
      });
      setEditOpen(false);
      setMessage("Candidate updated");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update candidate");
    } finally {
      setSaving(false);
    }
  }

  async function deleteCandidate() {
    setDeleting(true);
    setError(null);
    setMessage(null);
    try {
      await fetchJson(`/api/candidates/${id}`, { method: "DELETE" });
      setDeleteOpen(false);
      setMessage("Candidate deleted");
      router.push("/recruitment");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete candidate");
      setDeleting(false);
    }
  }

  async function sendJobOpening(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedJobId) {
      setError("Select or create a job opening from Recruitment first");
      return;
    }
    setSending(true);
    setError(null);
    setMessage(null);
    try {
      const result = await fetchJson<{ message?: string }>("/api/job-openings/send", {
        method: "POST",
        body: JSON.stringify({
          jobOpeningId: Number(selectedJobId),
          candidateIds: [Number(id)],
          customMessage: customMessage || null,
        }),
      });
      setMessage(result.message || "Job opening emailed to candidate");
      setMailOpen(false);
      setCustomMessage("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send email");
    } finally {
      setSending(false);
    }
  }

  async function updateStatus() {
    setMessage(null);
    try {
      await fetchJson(`/api/candidates/${id}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      });
      setMessage("Status updated");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Update failed");
    }
  }

  async function scheduleInterview(e: React.FormEvent) {
    e.preventDefault();
    try {
      await fetchJson(`/api/candidates/${id}/interviews`, {
        method: "POST",
        body: JSON.stringify(interview),
      });
      setMessage("Interview scheduled");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to schedule");
    }
  }

  async function uploadResume(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    try {
      await fetchJson(`/api/candidates/${id}/resume`, { method: "POST", body: form });
      setMessage("Resume uploaded");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Upload failed");
    } finally {
      e.target.value = "";
    }
  }

  function resumeUrl(resumeId: number, disposition: "inline" | "attachment") {
    const qs = disposition === "inline" ? "view=1" : "disposition=attachment";
    return `/api/candidates/${id}/resume/${resumeId}?${qs}`;
  }

  function extractDriveFileId(input?: string | null) {
    if (!input) return null;
    const fromPath = input.match(/\/file\/d\/([^/]+)/);
    if (fromPath?.[1]) return fromPath[1];
    const fromQuery = input.match(/[?&]id=([^&]+)/);
    if (fromQuery?.[1]) return fromQuery[1];
    if (/^[a-zA-Z0-9_-]{10,}$/.test(input)) return input;
    return null;
  }

  function resolveDriveLinks(resume: {
    storageType?: string | null;
    googleDriveUrl?: string | null;
    filePath?: string | null;
  }) {
    const isDrive =
      resume.storageType === "GOOGLE_DRIVE" ||
      Boolean(resume.googleDriveUrl) ||
      Boolean(resume.filePath?.includes("drive.google.com"));
    if (!isDrive) return null;
    const viewUrl =
      resume.googleDriveUrl ||
      (resume.filePath?.includes("drive.google.com") ? resume.filePath : null) ||
      candidate?.googleDriveUrl ||
      null;
    const fileId =
      extractDriveFileId(viewUrl) ||
      extractDriveFileId(candidate?.googleDriveFileId) ||
      null;
    const downloadUrl = fileId
      ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`
      : viewUrl;
    return { viewUrl, downloadUrl };
  }

  async function viewResume(
    resumeId: number,
    fileName: string,
    resume?: {
      storageType?: string | null;
      googleDriveUrl?: string | null;
      filePath?: string | null;
    }
  ) {
    setError(null);
    try {
      const drive = resume ? resolveDriveLinks(resume) : null;
      if (drive?.viewUrl) {
        window.open(drive.viewUrl, "_blank", "noopener,noreferrer");
        return;
      }

      // Same-origin navigation keeps session cookies and streams the file
      const opened = window.open(resumeUrl(resumeId, "inline"), "_blank", "noopener,noreferrer");
      if (!opened) {
        // Popup blocked — fall back to blob fetch
        const blob = await fetchBlob(resumeUrl(resumeId, "inline"));
        const url = URL.createObjectURL(blob);
        const ext = fileName.split(".").pop()?.toLowerCase() || "";
        if (ext === "pdf" || ["png", "jpg", "jpeg", "webp"].includes(ext)) {
          window.location.href = url;
        } else {
          const a = document.createElement("a");
          a.href = url;
          a.download = fileName;
          a.click();
        }
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to open resume");
    }
  }

  async function downloadResume(
    resumeId: number,
    fileName: string,
    resume?: {
      storageType?: string | null;
      googleDriveUrl?: string | null;
      filePath?: string | null;
    }
  ) {
    setError(null);
    try {
      const drive = resume ? resolveDriveLinks(resume) : null;
      if (drive?.downloadUrl) {
        window.open(drive.downloadUrl, "_blank", "noopener,noreferrer");
        return;
      }

      const blob = await fetchBlob(resumeUrl(resumeId, "attachment"));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName || "resume";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to download resume");
    }
  }

  async function hire() {
    try {
      const result = await fetchJson<any>(`/api/candidates/${id}`, {
        method: "PUT",
        body: JSON.stringify({
          convertToEmployee: true,
          joiningDate: new Date().toISOString().slice(0, 10),
        }),
      });
      setMessage(
        `Hired as ${result.employee?.employeeCode}. Temp password: ${result.tempPassword}`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Hire failed");
    }
  }

  if (loading && !candidate) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200" />
        <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    );
  }
  if (!candidate) return <Alert variant="error">{error || "Not found"}</Alert>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{candidate.fullName}</h1>
          <p className="text-sm text-muted-foreground">
            {candidate.candidateCode} · {candidate.email}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{candidate.status.replaceAll("_", " ")}</Badge>
          <Button type="button" variant="secondary" size="sm" onClick={openEdit}>
            <Pencil className="mr-1.5 h-4 w-4" />
            Edit
          </Button>
          {candidate.status !== "HIRED" ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="text-rose-700 hover:bg-rose-50"
              onClick={() => {
                setError(null);
                setDeleteOpen(true);
              }}
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              Delete
            </Button>
          ) : null}
        </div>
      </div>

      {error && !editOpen && !deleteOpen ? <Alert variant="error">{error}</Alert> : null}
      {message ? <Alert variant="success">{message}</Alert> : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
            <CardTitle>Profile</CardTitle>
            <Button type="button" variant="secondary" size="sm" onClick={openEdit}>
              <Pencil className="mr-1.5 h-4 w-4" />
              Edit profile
            </Button>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 text-sm">
            <div>
              <div className="text-muted-foreground">Phone</div>
              <div className="font-medium">{candidate.phone || "—"}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Experience</div>
              <div className="font-medium">{candidate.totalExperience ?? "—"} yrs</div>
            </div>
            <div>
              <div className="text-muted-foreground">Current company</div>
              <div className="font-medium">{candidate.currentCompany || "—"}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Designation</div>
              <div className="font-medium">{candidate.currentDesignation || "—"}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Education</div>
              <div className="font-medium">{candidate.education || "—"}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Location</div>
              <div className="font-medium">{candidate.currentLocation || "—"}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Primary technology</div>
              <div className="font-medium">
                {candidate.technologies?.find(
                  (t: any) => t.technology?.id === candidate.primaryTechnologyId
                )?.technology?.name ||
                  candidate.technologies?.[0]?.technology?.name ||
                  "—"}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">Secondary technology</div>
              <div className="font-medium">
                {candidate.technologies
                  ?.filter((t: any) => t.technology?.id !== candidate.primaryTechnologyId)
                  .map((t: any) => t.technology.name)
                  .join(", ") || "—"}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">Notice period</div>
              <div className="font-medium">
                {candidate.noticePeriodDays != null ? `${candidate.noticePeriodDays} days` : "—"}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">Source</div>
              <div className="font-medium">{candidate.applicationSource || "—"}</div>
            </div>
            <div className="sm:col-span-2">
              <div className="text-muted-foreground">HR remarks</div>
              <div className="font-medium">{candidate.hrRemarks || "—"}</div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Actions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label>Status</Label>
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                {[
                  "PENDING_REVIEW",
                  "RESUME_RECEIVED",
                  "SCREENING",
                  "SHORTLISTED",
                  "INTERVIEW_SCHEDULED",
                  "INTERVIEW_COMPLETED",
                  "SELECTED",
                  "REJECTED",
                  "HIRED",
                ].map((s) => (
                  <option key={s} value={s}>
                    {s.replaceAll("_", " ")}
                  </option>
                ))}
              </Select>
            </div>
            <Button className="w-full" onClick={updateStatus}>
              Update status
            </Button>
            <Button className="w-full" variant="secondary" onClick={() => setMailOpen(true)}>
              <Mail className="mr-2 h-4 w-4" />
              Send job opening email
            </Button>
            <div className="space-y-2">
              <Label>Upload / replace resume</Label>
              <Input
                type="file"
                accept=".pdf,.doc,.docx,application/pdf"
                onChange={uploadResume}
              />
              <p className="text-xs text-muted-foreground">PDF, DOC, or DOCX</p>
            </div>
            {candidate.status !== "HIRED" ? (
              <Button className="w-full" variant="soft" onClick={hire}>
                Convert to employee
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Modal
        open={mailOpen}
        onClose={() => setMailOpen(false)}
        title="Send job opening"
        description={`Email a job opening to ${candidate.fullName}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMailOpen(false)}>
              Cancel
            </Button>
            <Button form="candidate-job-mail" type="submit" loading={sending}>
              Send email
            </Button>
          </>
        }
      >
        <form id="candidate-job-mail" onSubmit={sendJobOpening} className="space-y-3">
          <div>
            <Label>Job opening</Label>
            <Select
              required
              value={selectedJobId}
              onChange={(e) => setSelectedJobId(e.target.value)}
            >
              <option value="">Select job opening</option>
              {jobOpenings.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title}
                  {job.location ? ` · ${job.location}` : ""}
                </option>
              ))}
            </Select>
            {!jobOpenings.length ? (
              <p className="mt-1 text-xs text-muted-foreground">
                No open jobs yet. Create one from Recruitment → Send job opening.
              </p>
            ) : null}
          </div>
          <div>
            <Label>Personal message (optional)</Label>
            <Textarea
              rows={3}
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              placeholder="We think this role matches your experience..."
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={editOpen}
        onClose={() => !saving && setEditOpen(false)}
        title="Edit candidate"
        description={`Update profile for ${candidate.fullName}`}
        footer={
          <>
            <Button variant="secondary" disabled={saving} onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button form="candidate-edit-form" type="submit" loading={saving}>
              Save changes
            </Button>
          </>
        }
      >
        {error && editOpen ? <Alert variant="error" className="mb-3">{error}</Alert> : null}
        <form id="candidate-edit-form" onSubmit={saveEdit} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="edit-fullName">Full name *</Label>
            <Input
              id="edit-fullName"
              required
              value={editForm.fullName}
              onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="edit-email">Email *</Label>
            <Input
              id="edit-email"
              type="email"
              required
              value={editForm.email}
              onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="edit-phone">Phone</Label>
            <Input
              id="edit-phone"
              value={editForm.phone}
              onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="edit-primaryTech">Primary technology</Label>
            <Select
              id="edit-primaryTech"
              value={editForm.primaryTechnologyId}
              onChange={(e) =>
                setEditForm((f) => ({
                  ...f,
                  primaryTechnologyId: e.target.value,
                  secondaryTechnologyIds: f.secondaryTechnologyIds.filter(
                    (tid) => String(tid) !== e.target.value
                  ),
                }))
              }
            >
              <option value="">Select technology</option>
              {technologies.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="edit-exp">Total experience (years)</Label>
            <Input
              id="edit-exp"
              type="number"
              min={0}
              step={0.1}
              value={editForm.totalExperience}
              onChange={(e) => setEditForm((f) => ({ ...f, totalExperience: e.target.value }))}
            />
          </div>
          <div className="sm:col-span-2">
            <Label>Secondary technologies</Label>
            <div className="mt-1 flex max-h-28 flex-wrap gap-2 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {technologies
                .filter((t) => String(t.id) !== editForm.primaryTechnologyId)
                .map((t) => {
                  const checked = editForm.secondaryTechnologyIds.includes(t.id);
                  return (
                    <label
                      key={t.id}
                      className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setEditForm((f) => ({
                            ...f,
                            secondaryTechnologyIds: e.target.checked
                              ? [...f.secondaryTechnologyIds, t.id]
                              : f.secondaryTechnologyIds.filter((tid) => tid !== t.id),
                          }))
                        }
                      />
                      {t.name}
                    </label>
                  );
                })}
              {!technologies.length ? (
                <span className="text-xs text-muted-foreground">No technologies configured</span>
              ) : null}
            </div>
          </div>
          <div>
            <Label htmlFor="edit-company">Current company</Label>
            <Input
              id="edit-company"
              value={editForm.currentCompany}
              onChange={(e) => setEditForm((f) => ({ ...f, currentCompany: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="edit-designation">Current designation</Label>
            <Input
              id="edit-designation"
              value={editForm.currentDesignation}
              onChange={(e) =>
                setEditForm((f) => ({ ...f, currentDesignation: e.target.value }))
              }
            />
          </div>
          <div>
            <Label htmlFor="edit-location">Current location</Label>
            <Input
              id="edit-location"
              value={editForm.currentLocation}
              onChange={(e) => setEditForm((f) => ({ ...f, currentLocation: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="edit-notice">Notice period (days)</Label>
            <Input
              id="edit-notice"
              type="number"
              min={0}
              value={editForm.noticePeriodDays}
              onChange={(e) => setEditForm((f) => ({ ...f, noticePeriodDays: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="edit-currentSalary">Current salary</Label>
            <Input
              id="edit-currentSalary"
              type="number"
              min={0}
              value={editForm.currentSalary}
              onChange={(e) => setEditForm((f) => ({ ...f, currentSalary: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="edit-expectedSalary">Expected salary</Label>
            <Input
              id="edit-expectedSalary"
              type="number"
              min={0}
              value={editForm.expectedSalary}
              onChange={(e) => setEditForm((f) => ({ ...f, expectedSalary: e.target.value }))}
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="edit-education">Education</Label>
            <Textarea
              id="edit-education"
              rows={2}
              value={editForm.education}
              onChange={(e) => setEditForm((f) => ({ ...f, education: e.target.value }))}
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="edit-skills">Additional skills</Label>
            <Textarea
              id="edit-skills"
              rows={2}
              value={editForm.additionalSkills}
              onChange={(e) => setEditForm((f) => ({ ...f, additionalSkills: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="edit-source">Application source</Label>
            <Input
              id="edit-source"
              value={editForm.applicationSource}
              onChange={(e) => setEditForm((f) => ({ ...f, applicationSource: e.target.value }))}
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="edit-remarks">HR remarks</Label>
            <Textarea
              id="edit-remarks"
              rows={3}
              value={editForm.hrRemarks}
              onChange={(e) => setEditForm((f) => ({ ...f, hrRemarks: e.target.value }))}
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => !deleting && setDeleteOpen(false)}
        title="Delete candidate"
        description="This removes the candidate from recruitment. Resumes are soft-deleted and can be restored only from the database."
        footer={
          <>
            <Button variant="secondary" disabled={deleting} onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              loading={deleting}
              className="bg-rose-600 text-white hover:bg-rose-700"
              onClick={() => void deleteCandidate()}
            >
              Delete candidate
            </Button>
          </>
        }
      >
        {error && deleteOpen ? <Alert variant="error" className="mb-3">{error}</Alert> : null}
        <p className="text-sm text-slate-700">
          Delete <strong>{candidate.fullName}</strong> ({candidate.candidateCode})? This cannot be
          undone from the UI.
        </p>
      </Modal>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Schedule interview</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={scheduleInterview} className="space-y-3">
              <div>
                <Label>Date & time</Label>
                <Input
                  type="datetime-local"
                  required
                  value={interview.scheduledAt}
                  onChange={(e) => setInterview({ ...interview, scheduledAt: e.target.value })}
                />
              </div>
              <div>
                <Label>Mode</Label>
                <Select
                  value={interview.mode}
                  onChange={(e) => setInterview({ ...interview, mode: e.target.value })}
                >
                  <option>Online</option>
                  <option>In-person</option>
                  <option>Phone</option>
                </Select>
              </div>
              <div>
                <Label>Notes</Label>
                <Textarea
                  value={interview.notes}
                  onChange={(e) => setInterview({ ...interview, notes: e.target.value })}
                />
              </div>
              <Button type="submit">Schedule</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Interviews</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {(candidate.interviews || []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No interviews yet.</p>
            ) : (
              candidate.interviews.map((i: any) => (
                <div key={i.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                  <div className="font-medium">{formatDate(i.scheduledAt, true)}</div>
                  <div className="text-muted-foreground">
                    {i.mode || "—"} · {i.status}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
          <CardTitle>Attached resumes</CardTitle>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-primary">
            <Upload className="h-4 w-4" />
            <span>Upload</span>
            <input
              type="file"
              className="sr-only"
              accept=".pdf,.doc,.docx,application/pdf"
              onChange={uploadResume}
            />
          </label>
        </CardHeader>
        <CardContent>
          {(candidate.resumes || []).length === 0 ? (
            <EmptyState
              title="No resume attached"
              description="Upload a PDF or DOCX resume for this candidate."
            />
          ) : (
            <div className="space-y-3">
              {(candidate.resumes || []).map((r: any) => (
                <div
                  key={r.id}
                  className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-medium text-slate-900">{r.fileName}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        Version {r.version}
                        {r.isCurrent ? " · Current" : ""}
                        {r.fileSize ? ` · ${Math.round(Number(r.fileSize) / 1024)} KB` : ""}
                        {r.createdAt ? ` · ${formatDate(r.createdAt)}` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => void viewResume(r.id, r.fileName, r)}
                    >
                      <Eye className="mr-1.5 h-4 w-4" />
                      View
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void downloadResume(r.id, r.fileName, r)}
                    >
                      <Download className="mr-1.5 h-4 w-4" />
                      Download
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
