"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Download,
  Eye,
  FileText,
  History,
  Mail,
  Printer,
  Save,
  Settings2,
  Stamp,
} from "lucide-react";
import { fetchJson, fetchBlob, ApiError } from "@/lib/api-client";
import { useSession } from "@/hooks/use-session";
import { fullName, dateInputValue } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { ImageDropzone } from "@/components/ui/image-dropzone";
import { plainToHtml, isHtmlContent } from "@/lib/rich-text";

const RichTextEditor = dynamic(
  () => import("@/components/ui/rich-text-editor").then((m) => m.RichTextEditor),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[240px] items-center justify-center rounded-lg border border-slate-200 bg-white">
        <Spinner />
      </div>
    ),
  }
);

type SignatureAssets = {
  signaturePath: string | null;
  stampPath: string | null;
  signatoryName: string;
  signatureUrl: string | null;
  stampUrl: string | null;
};

type EmployeeOption = {
  id: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
};

type Template = {
  id: number;
  code: string;
  name: string;
  category: string;
  content: string;
};

type Letterhead = {
  companyName: string;
  addressLine1?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  footerText?: string | null;
  logoPath?: string | null;
};

type PayrollOption = {
  id: number;
  year: number;
  month: number;
  netSalary: string | number;
  status: string;
};

export default function DocumentGeneratorPage() {
  const { user } = useSession();
  const isAdmin = user?.role === "SUPER_ADMIN";

  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [issueDate, setIssueDate] = useState(dateInputValue(new Date()));
  const [relievingDate, setRelievingDate] = useState("");
  const [hrName, setHrName] = useState("HR Manager");
  const [signatory, setSignatory] = useState("Authorized Signatory");
  const [payrollId, setPayrollId] = useState("");
  const [payrollOptions, setPayrollOptions] = useState<PayrollOption[]>([]);
  const [preview, setPreview] = useState("");
  const [payslipPreview, setPayslipPreview] = useState(false);
  const [letterhead, setLetterhead] = useState<Letterhead | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [useDigitalSignature, setUseDigitalSignature] = useState(true);
  const [includeStamp, setIncludeStamp] = useState(true);
  const [includeWatermark, setIncludeWatermark] = useState(true);
  const [signatureAssets, setSignatureAssets] = useState<SignatureAssets | null>(null);
  const [signatureFile, setSignatureFile] = useState<File | null>(null);
  const [stampFile, setStampFile] = useState<File | null>(null);
  const [signaturePreview, setSignaturePreview] = useState<string | null>(null);
  const [stampPreview, setStampPreview] = useState<string | null>(null);
  const [clearSignaturePending, setClearSignaturePending] = useState(false);
  const [clearStampPending, setClearStampPending] = useState(false);
  const [savingAssets, setSavingAssets] = useState(false);

  const selectedTemplate = useMemo(
    () => templates.find((t) => String(t.id) === templateId) || null,
    [templates, templateId]
  );
  const isPayslip = selectedTemplate?.code === "SALARY_SLIP";

  useEffect(() => {
    async function boot() {
      setLoading(true);
      try {
        const [empData, tplData, lh, sig] = await Promise.all([
          fetchJson<{ items: EmployeeOption[] }>("/api/employees?lite=1&pageSize=50", {
            cacheTtlMs: 45_000,
          }),
          fetchJson<Template[]>("/api/document-generator/templates", { cacheTtlMs: 45_000 }),
          fetchJson<Letterhead>("/api/document-generator/letterhead", { cacheTtlMs: 45_000 }),
          fetchJson<SignatureAssets>("/api/document-generator/signature").catch(() => null),
        ]);
        setEmployees(empData.items);
        setTemplates(tplData.filter((t) => (t as Template & { isActive?: boolean }).isActive !== false));
        setLetterhead(lh);
        if (sig) {
          setSignatureAssets(sig);
          setSignaturePreview(sig.signatureUrl);
          setStampPreview(sig.stampUrl);
          if (sig.signatoryName) setSignatory(sig.signatoryName);
        }
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load");
      } finally {
        setLoading(false);
      }
    }
    void boot();
  }, []);

  useEffect(() => {
    if (!employeeSearch.trim()) return;
    const t = setTimeout(() => {
      void fetchJson<{ items: EmployeeOption[] }>(
        `/api/employees?q=${encodeURIComponent(employeeSearch)}&pageSize=30`
      )
        .then((d) => setEmployees(d.items))
        .catch(() => undefined);
    }, 300);
    return () => clearTimeout(t);
  }, [employeeSearch]);

  useEffect(() => {
    if (!employeeId || !isPayslip) {
      setPayrollOptions([]);
      setPayrollId("");
      return;
    }
    void fetchJson<PayrollOption[]>(
      `/api/document-generator/payroll-options?employeeId=${employeeId}`
    )
      .then((items) => {
        setPayrollOptions(items);
        if (items[0]) setPayrollId(String(items[0].id));
      })
      .catch(() => setPayrollOptions([]));
  }, [employeeId, isPayslip]);

  useEffect(() => {
    if (!selectedTemplate) return;
    setTitle(selectedTemplate.name);
    setContent(plainToHtml(selectedTemplate.content));
    setSavedId(null);
    setPreview("");
    setPayslipPreview(false);
  }, [selectedTemplate]);

  async function runPreview() {
    if (!employeeId || !selectedTemplate) {
      setError("Select employee and document type");
      return;
    }
    setWorking(true);
    setError(null);
    setMessage(null);
    try {
      const data = await fetchJson<{
        content: string;
        title: string;
        letterhead: Letterhead;
        payrollId?: number | null;
        isPayslip?: boolean;
        payslipHtml?: string | null;
      }>("/api/document-generator/preview", {
        method: "POST",
        body: JSON.stringify({
          employeeId: Number(employeeId),
          templateId: selectedTemplate.id,
          content,
          title,
          payrollId: payrollId ? Number(payrollId) : null,
          extras: {
            document_date: issueDate
              ? new Date(issueDate).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })
              : "",
            relieving_date: relievingDate
              ? new Date(relievingDate).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })
              : "till date",
            hr_name: hrName,
            authorized_signatory: signatory,
          },
        }),
      });
      const isPay = Boolean(data.isPayslip || data.payslipHtml);
      setPayslipPreview(isPay);
      setPreview(data.payslipHtml || data.content);
      if (!isPay) setContent(data.content);
      setLetterhead(data.letterhead);
      if (data.payrollId) setPayrollId(String(data.payrollId));
      setMessage(
        isPay
          ? "Payslip table preview loaded from payroll"
          : "Preview updated with employee details"
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Preview failed");
    } finally {
      setWorking(false);
    }
  }

  function applySignatureAssets(saved: SignatureAssets) {
    setSignatureAssets(saved);
    setSignaturePreview(saved.signatureUrl);
    setStampPreview(saved.stampUrl);
    setSignatureFile(null);
    setStampFile(null);
    setClearSignaturePending(false);
    setClearStampPending(false);
    if (saved.signatoryName) setSignatory(saved.signatoryName);
  }

  async function persistSignatureAssets(showMessage = true) {
    const data = new FormData();
    data.append("signatoryName", signatory || "Authorized Signatory");
    if (clearSignaturePending) data.append("clearSignature", "1");
    else if (signatureFile) data.append("signature", signatureFile);
    if (clearStampPending) data.append("clearStamp", "1");
    else if (stampFile) data.append("stamp", stampFile);

    // POST + multipart is the most reliable path for file uploads
    const saved = await fetchJson<SignatureAssets>("/api/document-generator/signature", {
      method: "POST",
      body: data,
    });
    applySignatureAssets(saved);
    if (showMessage) setMessage("Digital signature / stamp saved for certificates");
    return saved;
  }

  async function saveSignatureAssets() {
    if (
      !signatureFile &&
      !stampFile &&
      !clearSignaturePending &&
      !clearStampPending &&
      !signatory.trim()
    ) {
      setError("Choose a signature/stamp image, remove an asset, or update signatory name");
      return;
    }
    setSavingAssets(true);
    setError(null);
    setMessage(null);
    try {
      await persistSignatureAssets(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save signature assets");
    } finally {
      setSavingAssets(false);
    }
  }

  async function uploadOneAsset(kind: "signature" | "stamp", file: File) {
    setSavingAssets(true);
    setError(null);
    setMessage(null);
    try {
      const data = new FormData();
      data.append("signatoryName", signatory || "Authorized Signatory");
      data.append(kind, file);
      const saved = await fetchJson<SignatureAssets>("/api/document-generator/signature", {
        method: "POST",
        body: data,
      });
      applySignatureAssets(saved);
      setMessage(
        kind === "stamp"
          ? "Company stamp uploaded and saved"
          : "Digital signature uploaded and saved"
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to upload image");
    } finally {
      setSavingAssets(false);
    }
  }

  async function removeSignatureAsset(kind: "signature" | "stamp") {
    setError(null);
    setMessage(null);

    // Clear UI immediately so Remove always feels responsive
    if (kind === "signature") {
      setSignatureFile(null);
      setSignaturePreview(null);
      setClearSignaturePending(true);
    } else {
      setStampFile(null);
      setStampPreview(null);
      setClearStampPending(true);
      setIncludeStamp(false);
    }

    try {
      // JSON clear is more reliable than DELETE across some proxies
      const saved = await fetchJson<SignatureAssets>("/api/document-generator/signature", {
        method: "POST",
        body: JSON.stringify(
          kind === "stamp" ? { clearStamp: true } : { clearSignature: true }
        ),
      });
      applySignatureAssets(saved);
      setMessage(kind === "stamp" ? "Company stamp removed" : "Digital signature removed");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to remove asset");
    }
  }

  async function saveDocument() {
    if (!employeeId || !selectedTemplate) {
      setError("Select employee and document type");
      return;
    }
    setWorking(true);
    setError(null);
    setMessage(null);
    try {
      // Persist any pending signature/stamp changes before generating the PDF
      if (
        !isPayslip &&
        (signatureFile || stampFile || clearSignaturePending || clearStampPending || signatory.trim())
      ) {
        try {
          await persistSignatureAssets(false);
        } catch (sigErr) {
          // Don't block document save for signatory-name-only failures; surface real upload errors
          if (signatureFile || stampFile || clearSignaturePending || clearStampPending) {
            throw sigErr;
          }
        }
      }

      const bodyContent = (preview || content || "").trim();
      if (!bodyContent) {
        setError("Document content is empty. Select a template or add content first.");
        return;
      }
      if (!title.trim()) {
        setError("Document title is required");
        return;
      }

      const created = await fetchJson<{ id: number }>("/api/document-generator/documents", {
        method: "POST",
        body: JSON.stringify({
          employeeId: Number(employeeId),
          templateId: selectedTemplate.id,
          documentType: selectedTemplate.code,
          title: title.trim(),
          content: bodyContent,
          issueDate,
          status: "FINAL",
          sharedWithEmployee: true,
          payrollId: payrollId ? Number(payrollId) : null,
          includeSignature: !isPayslip && useDigitalSignature,
          includeStamp: !isPayslip && useDigitalSignature && includeStamp,
          includeWatermark: !isPayslip && includeWatermark,
          extras: {
            document_date: issueDate
              ? new Date(issueDate).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })
              : "",
            relieving_date: relievingDate
              ? new Date(relievingDate).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })
              : "till date",
            hr_name: hrName,
            authorized_signatory: signatory,
          },
        }),
      });
      setSavedId(created.id);
      setMessage(`Document saved (#${created.id}). You can preview, print, download, or email PDF.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Save failed");
    } finally {
      setWorking(false);
    }
  }

  async function openPdf(download = false) {
    if (!savedId) {
      setError("Save the document first");
      return;
    }
    try {
      const qs = new URLSearchParams({ regenerate: "1" });
      if (download) qs.set("download", "1");
      const blob = await fetchBlob(
        `/api/document-generator/documents/${savedId}/pdf?${qs.toString()}`
      );
      const url = URL.createObjectURL(blob);
      if (download) {
        const a = document.createElement("a");
        a.href = url;
        a.download = `${selectedTemplate?.code || "document"}.pdf`;
        a.click();
      } else {
        window.open(url, "_blank");
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "PDF failed");
    }
  }

  async function sendToEmployee() {
    if (!savedId) {
      setError("Save the document first, then send it to the employee");
      return;
    }
    setSending(true);
    setError(null);
    setMessage(null);
    try {
      const result = await fetchJson<{ message?: string; to?: string }>(
        `/api/document-generator/documents/${savedId}/send`,
        {
          method: "POST",
          body: JSON.stringify({}),
        }
      );
      setMessage(result.message || `Document emailed to ${result.to || "employee"}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send email");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Employee Document Generator</h1>
          <p className="text-sm text-muted-foreground">
            Select employee → document type → edit → preview → save → print / download
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/document-generator/history">
            <Button variant="secondary">
              <History className="mr-2 h-4 w-4" />
              History
            </Button>
          </Link>
          <Link href="/document-generator/templates">
            <Button variant="secondary">
              <FileText className="mr-2 h-4 w-4" />
              Templates
            </Button>
          </Link>
          {isAdmin ? (
            <Link href="/document-generator/letterhead">
              <Button variant="secondary">
                <Settings2 className="mr-2 h-4 w-4" />
                Letterhead
              </Button>
            </Link>
          ) : null}
        </div>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {message ? <Alert>{message}</Alert> : null}
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner /> Loading templates…
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Generate Document</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Search employee</Label>
              <Input
                placeholder="Name or Employee ID"
                value={employeeSearch}
                onChange={(e) => setEmployeeSearch(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Employee</Label>
              <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                <option value="">Select employee</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.employeeCode} — {fullName(e.firstName, e.lastName)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Document type</Label>
              <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                <option value="">Select document type</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>

            {isPayslip ? (
              <div className="space-y-2">
                <Label>Payroll period</Label>
                <Select value={payrollId} onChange={(e) => setPayrollId(e.target.value)}>
                  <option value="">Select payroll</option>
                  {payrollOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {String(p.month).padStart(2, "0")}/{p.year} — Net ₹
                      {Number(p.netSalary).toLocaleString("en-IN")} ({p.status})
                    </option>
                  ))}
                </Select>
                <p className="text-xs text-muted-foreground">
                  Salary slip uses a fixed table layout (employee details + earnings/deductions)
                  matching your company payslip format. Click Preview to load the table from
                  payroll.
                </p>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Issue date</Label>
                <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Relieving date (if applicable)</Label>
                <Input
                  type="date"
                  value={relievingDate}
                  onChange={(e) => setRelievingDate(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>HR name</Label>
                <Input value={hrName} onChange={(e) => setHrName(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Authorized signatory</Label>
                <Input value={signatory} onChange={(e) => setSignatory(e.target.value)} />
              </div>
            </div>

            {!isPayslip ? (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeWatermark}
                    onChange={(e) => setIncludeWatermark(e.target.checked)}
                  />
                  <span className="text-sm font-semibold text-slate-800">
                    Enable watermark
                  </span>
                </label>
                <p className="text-xs text-muted-foreground">
                  Places a light company logo watermark in the center of the page (behind the text).
                  Enabled by default for certificates and letters.
                </p>

                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={useDigitalSignature}
                    onChange={(e) => setUseDigitalSignature(e.target.checked)}
                  />
                  <Stamp className="h-4 w-4 text-teal-700" />
                  <span className="text-sm font-semibold text-slate-800">
                    Add Authorized Signatory on PDF
                  </span>
                </label>
                <p className="text-xs text-muted-foreground">
                  Shows the signatory name and &quot;Authorized Signatory&quot; on the certificate.
                  Optionally attach signature and stamp images below.
                </p>

                {useDigitalSignature ? (
                  <div className="space-y-4 border-t border-slate-200 pt-3">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={includeStamp}
                        onChange={(e) => setIncludeStamp(e.target.checked)}
                      />
                      Include company stamp on PDF
                    </label>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <ImageDropzone
                        label="Digital signature"
                        hint="Drag & drop signature image · PNG/JPG/WEBP"
                        previewUrl={signaturePreview}
                        onFile={(file) => {
                          setSignatureFile(file);
                          setClearSignaturePending(false);
                          setSignaturePreview(URL.createObjectURL(file));
                          setUseDigitalSignature(true);
                          void uploadOneAsset("signature", file);
                        }}
                        onClear={() => void removeSignatureAsset("signature")}
                      />

                      <ImageDropzone
                        label="Company stamp"
                        hint="Drag & drop stamp image · PNG/JPG/WEBP"
                        previewUrl={stampPreview}
                        rounded="full"
                        onFile={(file) => {
                          setStampFile(file);
                          setClearStampPending(false);
                          setStampPreview(URL.createObjectURL(file));
                          setIncludeStamp(true);
                          setUseDigitalSignature(true);
                          void uploadOneAsset("stamp", file);
                        }}
                        onClear={() => void removeSignatureAsset("stamp")}
                      />
                    </div>

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={savingAssets}
                      onClick={() => void saveSignatureAssets()}
                    >
                      Save signature / stamp
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      Dropping an image uploads it immediately. Use Remove to delete a saved stamp
                      or signature. Assets are reused on future certificates.
                      {signatureAssets?.signaturePath || signatureAssets?.stampPath
                        ? " Company assets are already configured."
                        : ""}
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-2">
              <Label>Document title</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>

            <div className="space-y-2">
              <Label>Document content</Label>
              <RichTextEditor
                value={content}
                onChange={setContent}
                minHeight={300}
                placeholder="Edit document content. Use {{placeholders}} for auto-fill fields."
              />
              <p className="text-xs text-muted-foreground">
                Use the toolbar for bold, alignment, lists, and headings. Placeholders like{" "}
                {"{{employee_name}}"} are filled automatically.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => void runPreview()} disabled={working}>
                <Eye className="mr-2 h-4 w-4" />
                Preview
              </Button>
              <Button type="button" onClick={() => void saveDocument()} disabled={working}>
                <Save className="mr-2 h-4 w-4" />
                Save Document
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={!savedId}
                onClick={() => void openPdf(false)}
              >
                <Printer className="mr-2 h-4 w-4" />
                Print PDF
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={!savedId}
                onClick={() => void openPdf(true)}
              >
                <Download className="mr-2 h-4 w-4" />
                Download PDF
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={!savedId || sending}
                loading={sending}
                onClick={() => void sendToEmployee()}
              >
                <Mail className="mr-2 h-4 w-4" />
                Send to employee
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Send to employee emails the PDF to the selected employee&apos;s email. Configure SMTP
              under{" "}
              <Link href="/settings" className="underline">
                Settings → Email / SMTP
              </Link>
              .
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Live preview</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border-2 border-slate-900 bg-white p-2 shadow-sm">
              <div className="relative flex min-h-[560px] flex-col border border-slate-800 bg-white">
                {payslipPreview ? (
                  <div className="min-h-[420px] overflow-x-auto px-3 py-4 text-slate-900">
                    <div
                      dangerouslySetInnerHTML={{
                        __html:
                          preview ||
                          "<p style='text-align:center'>Select employee and payroll period, then click Preview.</p>",
                      }}
                    />
                  </div>
                ) : (
                  <>
                    {!isPayslip && includeWatermark ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src="/letterhead/logo.png"
                        alt=""
                        aria-hidden
                        className="pointer-events-none absolute left-1/2 top-1/2 z-0 h-40 w-auto max-w-[70%] -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.08]"
                        onError={(e) => {
                          const el = e.target as HTMLImageElement;
                          if (!el.src.includes("logo.jpeg")) el.src = "/letterhead/logo.jpeg";
                          else el.style.display = "none";
                        }}
                      />
                    ) : null}
                    <div className="relative z-10 flex justify-center px-5 pt-6 pb-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src="/letterhead/logo.png"
                        alt="Company logo"
                        className="h-14 w-auto max-w-[260px] object-contain"
                        onError={(e) => {
                          const el = e.target as HTMLImageElement;
                          if (!el.src.includes("logo.jpeg")) el.src = "/letterhead/logo.jpeg";
                          else el.style.display = "none";
                        }}
                      />
                    </div>
                    <div className="relative z-10 min-h-[360px] flex-1 space-y-4 px-8 py-6 pb-8 text-sm leading-7 text-slate-800">
                      <h2 className="text-center text-xl font-bold uppercase tracking-wide text-slate-900">
                        {title || "Document"}
                      </h2>
                      <div className="mx-auto h-0.5 w-24 bg-teal-700" />
                      {(() => {
                        const body =
                          preview || content || "Select an employee and document type to preview.";
                        if (isHtmlContent(body)) {
                          return (
                            <div
                              className="prose prose-sm max-w-none prose-p:my-3 prose-headings:text-slate-900"
                              dangerouslySetInnerHTML={{ __html: body }}
                            />
                          );
                        }
                        return body
                          .split(/\n{2,}/)
                          .filter((para) => !/^authorized signatory/i.test(para.trim()))
                          .map((para, idx) => (
                            <p
                              key={idx}
                              className={
                                /^to whom it may concern/i.test(para.trim())
                                  ? "font-semibold"
                                  : "whitespace-pre-wrap"
                              }
                            >
                              {para}
                            </p>
                          ));
                      })()}

                      {!isPayslip && !payslipPreview && useDigitalSignature ? (
                        <div className="mt-10 flex items-end justify-between gap-6 px-2">
                          <div className="w-28">
                            {includeStamp && stampPreview ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={stampPreview}
                                alt="Company stamp"
                                className="h-24 w-24 object-contain opacity-90"
                              />
                            ) : includeStamp ? (
                              <div className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-dashed border-rose-300 text-[10px] text-rose-400">
                                Stamp
                              </div>
                            ) : null}
                          </div>
                          <div className="min-w-[160px] text-left">
                            {signaturePreview ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={signaturePreview}
                                alt="Digital signature"
                                className="mb-1 h-14 w-auto max-w-[180px] object-contain"
                              />
                            ) : (
                              <div className="mb-2 h-10 border-b border-slate-400 italic text-slate-400">
                                Signature
                              </div>
                            )}
                            <div className="font-semibold text-slate-900">
                              {signatory?.trim() || "Authorized Signatory"}
                            </div>
                            {includeStamp || signaturePreview ? (
                              <div className="text-[10px] text-slate-400">
                                Digitally signed with company stamp
                              </div>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </div>
                    <div className="relative z-10 mt-auto border-t border-teal-700 px-5 pb-5 pt-3 text-center text-[11px] leading-5 text-slate-600">
                      <div>
                        {letterhead?.addressLine1 ||
                          letterhead?.footerText?.split(/\s{2,}(?=Phone)/i)[0] ||
                          ""}
                      </div>
                      <div>
                        {[
                          letterhead?.phone
                            ? /^phone\s*no\s*:/i.test(letterhead.phone.trim())
                              ? letterhead.phone.trim()
                              : `Phone No : ${letterhead.phone.trim()}`
                            : "",
                          letterhead?.email ? `E-MAIL : ${letterhead.email}` : "",
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </div>
                      {letterhead?.website ? (
                        <div className="mt-0.5 text-teal-700">{letterhead.website}</div>
                      ) : null}
                    </div>
                  </>
                )}
              </div>
            </div>
            {savedId ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Saved document ID: {savedId}. PDF matches this letterhead layout.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
