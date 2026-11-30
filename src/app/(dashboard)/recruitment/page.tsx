"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Briefcase, Mail, Plus, Search } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Modal } from "@/components/ui/modal";
import { Label } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/utils";

type Candidate = {
  id: number;
  candidateCode: string;
  fullName: string;
  email: string;
  phone?: string | null;
  status: string;
  totalExperience?: number | string | null;
  applicationDate?: string | null;
  createdAt?: string | null;
  primaryTechnologyId?: number | null;
  technologies: { technology: { id: number; name: string } }[];
};

type JobOpening = {
  id: number;
  title: string;
  department?: string | null;
  location?: string | null;
  employmentType: string;
  experienceMin?: number | string | null;
  experienceMax?: number | string | null;
  skills?: string | null;
  description: string;
  responsibilities?: string | null;
  requirements?: string | null;
  benefits?: string | null;
  salaryRange?: string | null;
  applyEmail?: string | null;
  applyUrl?: string | null;
  technologyId?: number | null;
  technology?: { id: number; name: string } | null;
};

const STATUSES = [
  "PENDING_REVIEW",
  "RESUME_RECEIVED",
  "SCREENING",
  "SHORTLISTED",
  "INTERVIEW_SCHEDULED",
  "INTERVIEW_COMPLETED",
  "SELECTED",
  "REJECTED",
  "HIRED",
];

const emptyJobForm = {
  title: "",
  department: "",
  location: "",
  employmentType: "FULL_TIME",
  experienceMin: "",
  experienceMax: "",
  technologyId: "",
  skills: "",
  description: "",
  responsibilities: "",
  requirements: "",
  benefits: "",
  salaryRange: "",
  applyEmail: "",
  applyUrl: "",
  saveOpening: true,
};

export default function RecruitmentPage() {
  const [items, setItems] = useState<Candidate[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [technologies, setTechnologies] = useState<{ id: number; name: string }[]>([]);
  const [jobOpenings, setJobOpenings] = useState<JobOpening[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [technologyId, setTechnologyId] = useState("");
  const [open, setOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [recipientMode, setRecipientMode] = useState<"selected" | "specific">("selected");
  const [specificCandidateId, setSpecificCandidateId] = useState("");
  const [jobMode, setJobMode] = useState<"existing" | "new">("new");
  const [selectedJobId, setSelectedJobId] = useState("");
  const [customMessage, setCustomMessage] = useState("");
  const [jobForm, setJobForm] = useState(emptyJobForm);
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    phone: "",
    primaryTechnologyId: "" as string,
    secondaryTechnologyIds: [] as number[],
    totalExperience: "",
    currentCompany: "",
  });

  const selectedCandidates = useMemo(
    () => items.filter((c) => selectedIds.includes(c.id)),
    [items, selectedIds]
  );

  const load = useCallback(
    async (pageNum = page) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(pageNum),
          pageSize: String(pageSize),
          lite: "1",
        });
        if (q) params.set("q", q);
        if (status) params.set("status", status);
        if (technologyId) params.set("technologyId", technologyId);
        const data = await fetchJson<{
          items: Candidate[];
          pagination?: { total?: number };
          total?: number;
        }>(`/api/candidates?${params}`, {
          cacheTtlMs: LIST_CACHE_TTL_MS,
        });
        const list = data.items || [];
        setItems(list);
        setTotal(data.pagination?.total ?? data.total ?? list.length);
        setSelectedIds((prev) => prev.filter((id) => list.some((c) => c.id === id)));
      } catch {
        setItems([]);
        setTotal(0);
      } finally {
        setLoading(false);
      }
    },
    [page, q, status, technologyId]
  );

  async function loadJobs() {
    try {
      const data = await fetchJson<{ items: JobOpening[] }>("/api/job-openings?status=OPEN", {
        cacheTtlMs: LIST_CACHE_TTL_MS,
      });
      setJobOpenings(data.items || []);
    } catch {
      setJobOpenings([]);
    }
  }

  useEffect(() => {
    void fetchJson<{ id: number; name: string }[]>("/api/technologies", {
      cacheTtlMs: REF_CACHE_TTL_MS,
    })
      .catch(() => [] as { id: number; name: string }[])
      .then(setTechnologies);
    void loadJobs();
  }, []);

  useEffect(() => {
    void load(page);
  }, [load, page]);

  function applyFilters() {
    setPage(1);
    void load(1);
  }

  function toggleOne(id: number) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleAll() {
    if (selectedIds.length === items.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((c) => c.id));
    }
  }

  function openMailModal(mode: "selected" | "specific", candidateId?: number) {
    setError(null);
    setMessage(null);
    setRecipientMode(mode);
    if (mode === "specific" && candidateId) {
      setSpecificCandidateId(String(candidateId));
    } else if (mode === "selected" && selectedIds.length === 0) {
      setError("Select at least one candidate first");
      return;
    }
    setJobMode(jobOpenings.length ? "existing" : "new");
    setSelectedJobId(jobOpenings[0] ? String(jobOpenings[0].id) : "");
    setMailOpen(true);
  }

  function toggleSecondaryTech(id: number) {
    setForm((prev) => {
      const exists = prev.secondaryTechnologyIds.includes(id);
      return {
        ...prev,
        secondaryTechnologyIds: exists
          ? prev.secondaryTechnologyIds.filter((x) => x !== id)
          : [...prev.secondaryTechnologyIds, id],
      };
    });
  }

  function techName(id?: number | null) {
    if (!id) return null;
    return technologies.find((t) => t.id === id)?.name || null;
  }

  async function createCandidate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const primaryId = form.primaryTechnologyId ? Number(form.primaryTechnologyId) : null;
      const secondaryIds = form.secondaryTechnologyIds.filter((id) => id !== primaryId);
      await fetchJson("/api/candidates", {
        method: "POST",
        body: JSON.stringify({
          fullName: form.fullName,
          email: form.email,
          phone: form.phone || null,
          primaryTechnologyId: primaryId,
          technologyIds: secondaryIds,
          totalExperience: form.totalExperience ? Number(form.totalExperience) : null,
          currentCompany: form.currentCompany || null,
        }),
      });
      setOpen(false);
      setForm({
        fullName: "",
        email: "",
        phone: "",
        primaryTechnologyId: "",
        secondaryTechnologyIds: [],
        totalExperience: "",
        currentCompany: "",
      });
      setPage(1);
      await load(1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create candidate");
    } finally {
      setSaving(false);
    }
  }

  async function sendJobMails(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    setMessage(null);

    const targetIds =
      recipientMode === "specific"
        ? specificCandidateId
          ? [Number(specificCandidateId)]
          : []
        : selectedIds;

    if (!targetIds.length) {
      setError("Select at least one candidate");
      setSending(false);
      return;
    }

    try {
      const payload: Record<string, unknown> = {
        candidateIds: targetIds,
        customMessage: customMessage || null,
      };

      if (jobMode === "existing") {
        if (!selectedJobId) {
          setError("Select a job opening");
          setSending(false);
          return;
        }
        payload.jobOpeningId = Number(selectedJobId);
      } else {
        if (!jobForm.title.trim() || jobForm.description.trim().length < 10) {
          setError("Job title and description (min 10 chars) are required");
          setSending(false);
          return;
        }
        payload.job = {
          title: jobForm.title,
          department: jobForm.department || null,
          location: jobForm.location || null,
          employmentType: jobForm.employmentType,
          experienceMin: jobForm.experienceMin ? Number(jobForm.experienceMin) : null,
          experienceMax: jobForm.experienceMax ? Number(jobForm.experienceMax) : null,
          technologyId: jobForm.technologyId ? Number(jobForm.technologyId) : null,
          skills: jobForm.skills || null,
          description: jobForm.description,
          responsibilities: jobForm.responsibilities || null,
          requirements: jobForm.requirements || null,
          benefits: jobForm.benefits || null,
          salaryRange: jobForm.salaryRange || null,
          applyEmail: jobForm.applyEmail || null,
          applyUrl: jobForm.applyUrl || null,
          saveOpening: jobForm.saveOpening,
        };
      }

      const result = await fetchJson<{ message?: string }>("/api/job-openings/send", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setMessage(result.message || "Job opening emails sent");
      setMailOpen(false);
      setCustomMessage("");
      setJobForm(emptyJobForm);
      setSelectedIds([]);
      await loadJobs();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send job emails");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Recruitment</h1>
          <p className="text-sm text-muted-foreground">
            Track candidates and email job openings to selected talent
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={!selectedIds.length}
            onClick={() => openMailModal("selected")}
          >
            <Mail className="mr-2 h-4 w-4" />
            Send job opening ({selectedIds.length})
          </Button>
          <Button variant="secondary" onClick={() => openMailModal("specific")}>
            <Briefcase className="mr-2 h-4 w-4" />
            Email specific candidate
          </Button>
          <Button onClick={() => setOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Add Candidate
          </Button>
        </div>
      </div>

      {error && !mailOpen && !open ? <Alert variant="error">{error}</Alert> : null}
      {message ? <Alert>{message}</Alert> : null}

      <Card>
        <CardContent className="grid gap-3 p-4 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              className="pl-9"
              placeholder="Search name, email, skills..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyFilters();
              }}
            />
          </div>
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replaceAll("_", " ")}
              </option>
            ))}
          </Select>
          <div className="flex gap-2">
            <Select
              value={technologyId}
              onChange={(e) => setTechnologyId(e.target.value)}
              className="flex-1"
            >
              <option value="">All technologies</option>
              {technologies.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
            <Button variant="secondary" onClick={applyFilters}>
              Filter
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle>Candidates</CardTitle>
          {selectedIds.length ? (
            <p className="text-sm text-muted-foreground">{selectedIds.length} selected</p>
          ) : null}
        </CardHeader>
        <CardContent>
          {loading ? (
            <Spinner />
          ) : items.length === 0 ? (
            <EmptyState title="No candidates" description="Add a candidate to start recruiting." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <input
                      type="checkbox"
                      checked={items.length > 0 && selectedIds.length === items.length}
                      onChange={toggleAll}
                      aria-label="Select all candidates"
                    />
                  </TableHead>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Technologies</TableHead>
                  <TableHead>Exp</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Applied</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(c.id)}
                        onChange={() => toggleOne(c.id)}
                        aria-label={`Select ${c.fullName}`}
                      />
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/recruitment/${c.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {c.candidateCode}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{c.fullName}</div>
                      <div className="text-xs text-muted-foreground">{c.email}</div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm">
                        {techName(c.primaryTechnologyId) ||
                          c.technologies[0]?.technology.name ||
                          "—"}
                      </div>
                      {(() => {
                        const secondary = c.technologies
                          .map((t) => t.technology)
                          .filter((t) => t.id !== c.primaryTechnologyId);
                        if (!secondary.length) return null;
                        return (
                          <div className="text-xs text-muted-foreground">
                            Secondary: {secondary.map((t) => t.name).join(", ")}
                          </div>
                        );
                      })()}
                    </TableCell>
                    <TableCell>
                      {c.totalExperience != null ? `${c.totalExperience} yrs` : "—"}
                    </TableCell>
                    <TableCell>
                      <Badge>{c.status.replaceAll("_", " ")}</Badge>
                    </TableCell>
                    <TableCell>{formatDate(c.applicationDate || c.createdAt)}</TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Send job opening"
                        onClick={() => openMailModal("specific", c.id)}
                      >
                        <Mail className="h-4 w-4" />
                      </Button>
                    </TableCell>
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

      <Modal open={open} onClose={() => setOpen(false)} title="Add Candidate">
        <form onSubmit={createCandidate} className="space-y-3">
          {error ? <Alert variant="error">{error}</Alert> : null}
          <div>
            <Label>Full name</Label>
            <Input
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            />
          </div>
          <div>
            <Label>Email</Label>
            <Input
              required
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
          <div>
            <Label>Phone</Label>
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div>
            <Label>Primary technology</Label>
            <Select
              value={form.primaryTechnologyId}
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
          <div>
            <Label>Secondary technology</Label>
            <p className="mb-2 text-xs text-muted-foreground">
              Select one or more additional technologies
            </p>
            <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3">
              {technologies.filter((t) => String(t.id) !== form.primaryTechnologyId).length ===
              0 ? (
                <p className="text-xs text-slate-500">No other technologies available.</p>
              ) : (
                technologies
                  .filter((t) => String(t.id) !== form.primaryTechnologyId)
                  .map((t) => {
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
                          onChange={() => toggleSecondaryTech(t.id)}
                        />
                        <span>{t.name}</span>
                      </label>
                    );
                  })
              )}
            </div>
            {form.secondaryTechnologyIds.length > 0 ? (
              <p className="mt-1.5 text-xs text-slate-500">
                Selected:{" "}
                {form.secondaryTechnologyIds
                  .map((id) => techName(id))
                  .filter(Boolean)
                  .join(", ")}
              </p>
            ) : null}
          </div>
          <div>
            <Label>Total experience (years)</Label>
            <Input
              type="number"
              step="0.1"
              value={form.totalExperience}
              onChange={(e) => setForm({ ...form, totalExperience: e.target.value })}
            />
          </div>
          <div>
            <Label>Current company</Label>
            <Input
              value={form.currentCompany}
              onChange={(e) => setForm({ ...form, currentCompany: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Create"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={mailOpen}
        onClose={() => setMailOpen(false)}
        title="Send job opening email"
        description="Email a polished job opening template to one or more candidates."
        size="xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setMailOpen(false)}>
              Cancel
            </Button>
            <Button form="job-opening-mail" type="submit" loading={sending}>
              <Mail className="mr-2 h-4 w-4" />
              Send email
            </Button>
          </>
        }
      >
        <form id="job-opening-mail" onSubmit={sendJobMails} className="space-y-4">
          {error ? <Alert variant="error">{error}</Alert> : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm">
              <input
                type="radio"
                checked={recipientMode === "selected"}
                onChange={() => setRecipientMode("selected")}
              />
              Multi-select candidates ({selectedCandidates.length})
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm">
              <input
                type="radio"
                checked={recipientMode === "specific"}
                onChange={() => setRecipientMode("specific")}
              />
              Specific candidate
            </label>
          </div>

          {recipientMode === "selected" ? (
            <div className="max-h-28 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              {selectedCandidates.length ? (
                selectedCandidates.map((c) => (
                  <div key={c.id} className="flex justify-between gap-2 py-1">
                    <span>
                      {c.fullName}{" "}
                      <span className="text-xs text-muted-foreground">({c.candidateCode})</span>
                    </span>
                    <span className="text-xs text-muted-foreground">{c.email}</span>
                  </div>
                ))
              ) : (
                <p className="text-muted-foreground">No candidates selected in the table.</p>
              )}
            </div>
          ) : (
            <div>
              <Label>Candidate</Label>
              <Select
                required
                value={specificCandidateId}
                onChange={(e) => setSpecificCandidateId(e.target.value)}
              >
                <option value="">Select candidate</option>
                {items.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.candidateCode} — {c.fullName} ({c.email})
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm">
              <input
                type="radio"
                checked={jobMode === "existing"}
                onChange={() => setJobMode("existing")}
              />
              Use saved job opening
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm">
              <input type="radio" checked={jobMode === "new"} onChange={() => setJobMode("new")} />
              Create new job opening
            </label>
          </div>

          {jobMode === "existing" ? (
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
                  No saved openings yet — switch to “Create new job opening”.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-slate-200 p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Label>Job title</Label>
                  <Input
                    required
                    value={jobForm.title}
                    onChange={(e) => setJobForm({ ...jobForm, title: e.target.value })}
                    placeholder="Senior React Developer"
                  />
                </div>
                <div>
                  <Label>Department</Label>
                  <Input
                    value={jobForm.department}
                    onChange={(e) => setJobForm({ ...jobForm, department: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Location</Label>
                  <Input
                    value={jobForm.location}
                    onChange={(e) => setJobForm({ ...jobForm, location: e.target.value })}
                    placeholder="Mohali / Remote"
                  />
                </div>
                <div>
                  <Label>Employment type</Label>
                  <Select
                    value={jobForm.employmentType}
                    onChange={(e) => setJobForm({ ...jobForm, employmentType: e.target.value })}
                  >
                    <option value="FULL_TIME">Full-time</option>
                    <option value="PART_TIME">Part-time</option>
                    <option value="CONTRACT">Contract</option>
                    <option value="INTERN">Internship</option>
                  </Select>
                </div>
                <div>
                  <Label>Technology</Label>
                  <Select
                    value={jobForm.technologyId}
                    onChange={(e) => setJobForm({ ...jobForm, technologyId: e.target.value })}
                  >
                    <option value="">Select</option>
                    {technologies.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label>Experience min (yrs)</Label>
                  <Input
                    type="number"
                    step="0.1"
                    value={jobForm.experienceMin}
                    onChange={(e) => setJobForm({ ...jobForm, experienceMin: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Experience max (yrs)</Label>
                  <Input
                    type="number"
                    step="0.1"
                    value={jobForm.experienceMax}
                    onChange={(e) => setJobForm({ ...jobForm, experienceMax: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Salary range</Label>
                  <Input
                    value={jobForm.salaryRange}
                    onChange={(e) => setJobForm({ ...jobForm, salaryRange: e.target.value })}
                    placeholder="₹8–12 LPA"
                  />
                </div>
                <div>
                  <Label>Apply email</Label>
                  <Input
                    type="email"
                    value={jobForm.applyEmail}
                    onChange={(e) => setJobForm({ ...jobForm, applyEmail: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label>Skills (comma or new line)</Label>
                  <Input
                    value={jobForm.skills}
                    onChange={(e) => setJobForm({ ...jobForm, skills: e.target.value })}
                    placeholder="React, Node.js, TypeScript"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label>Job description</Label>
                  <Textarea
                    required
                    rows={4}
                    value={jobForm.description}
                    onChange={(e) => setJobForm({ ...jobForm, description: e.target.value })}
                    placeholder="Describe the role and team..."
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label>Responsibilities (one per line)</Label>
                  <Textarea
                    rows={3}
                    value={jobForm.responsibilities}
                    onChange={(e) => setJobForm({ ...jobForm, responsibilities: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label>Requirements (one per line)</Label>
                  <Textarea
                    rows={3}
                    value={jobForm.requirements}
                    onChange={(e) => setJobForm({ ...jobForm, requirements: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label>Benefits (one per line)</Label>
                  <Textarea
                    rows={2}
                    value={jobForm.benefits}
                    onChange={(e) => setJobForm({ ...jobForm, benefits: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label>Apply / careers URL</Label>
                  <Input
                    value={jobForm.applyUrl}
                    onChange={(e) => setJobForm({ ...jobForm, applyUrl: e.target.value })}
                    placeholder="https://company.com/careers"
                  />
                </div>
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={jobForm.saveOpening}
                    onChange={(e) => setJobForm({ ...jobForm, saveOpening: e.target.checked })}
                  />
                  Save this job opening for reuse
                </label>
              </div>
            </div>
          )}

          <div>
            <Label>Personal message (optional)</Label>
            <Textarea
              rows={3}
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              placeholder="We reviewed your profile and think this role could be a great fit..."
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
