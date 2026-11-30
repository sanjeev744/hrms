"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Eye, Mail, Search } from "lucide-react";
import { fetchJson, fetchBlob, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { fullName, formatDate } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type DocRow = {
  id: number;
  documentCode: string;
  title: string;
  documentType: string;
  issueDate: string;
  status: string;
  templateVersion: number;
  createdAt: string;
  employee: { id: number; firstName: string; lastName: string; employeeCode: string };
  generatedBy?: { email: string } | null;
};

export default function DocumentHistoryPage() {
  const [items, setItems] = useState<DocRow[]>([]);
  const [q, setQ] = useState("");
  const [documentType, setDocumentType] = useState("");
  const [status, setStatus] = useState("");
  const [templates, setTemplates] = useState<{ code: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [sendingId, setSendingId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (documentType) params.set("documentType", documentType);
      if (status) params.set("status", status);
      const data = await fetchJson<{ items: DocRow[] }>(
        `/api/document-generator/documents?${params}`,
        { cacheTtlMs: LIST_CACHE_TTL_MS }
      );
      setItems(data.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load history");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.all([
      load(),
      fetchJson<{ code: string; name: string }[]>("/api/document-generator/templates", {
        cacheTtlMs: REF_CACHE_TTL_MS,
      })
        .then(setTemplates)
        .catch(() => setTemplates([])),
    ]);
  }, []);

  async function openPdf(id: number, download = false) {
    try {
      const blob = await fetchBlob(
        `/api/document-generator/documents/${id}/pdf?${download ? "download=1" : ""}`
      );
      const url = URL.createObjectURL(blob);
      if (download) {
        const a = document.createElement("a");
        a.href = url;
        a.download = `document-${id}.pdf`;
        a.click();
      } else {
        window.open(url, "_blank");
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "PDF failed");
    }
  }

  async function sendToEmployee(id: number) {
    setSendingId(id);
    setError(null);
    setMessage(null);
    try {
      const result = await fetchJson<{ message?: string; to?: string }>(
        `/api/document-generator/documents/${id}/send`,
        { method: "POST", body: JSON.stringify({}) }
      );
      setMessage(result.message || `Document emailed to ${result.to || "employee"}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send email");
    } finally {
      setSendingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Document History</h1>
          <p className="text-sm text-muted-foreground">
            Search, preview, download, and reprint generated employee documents
          </p>
        </div>
        <Link href="/document-generator">
          <Button variant="secondary">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Generator
          </Button>
        </Link>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {message ? <Alert>{message}</Alert> : null}

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 md:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              className="pl-9"
              placeholder="Search by employee, title, or document code"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void load()}
            />
          </div>
          <Select
            className="md:w-56"
            value={documentType}
            onChange={(e) => setDocumentType(e.target.value)}
          >
            <option value="">All types</option>
            {templates.map((t) => (
              <option key={t.code} value={t.code}>
                {t.name}
              </option>
            ))}
          </Select>
          <Select className="md:w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All status</option>
            <option value="DRAFT">Draft</option>
            <option value="FINAL">Final</option>
            <option value="SHARED">Shared</option>
            <option value="ARCHIVED">Archived</option>
          </Select>
          <Button onClick={() => void load()}>Search</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Generated documents</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Spinner />
          ) : items.length === 0 ? (
            <EmptyState title="No documents found" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Employee</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead>Issue date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((doc) => (
                  <TableRow key={doc.id}>
                    <TableCell className="font-mono text-xs">{doc.documentCode}</TableCell>
                    <TableCell>
                      <div className="font-medium">
                        {fullName(doc.employee.firstName, doc.employee.lastName)}
                      </div>
                      <div className="text-xs text-muted-foreground">{doc.employee.employeeCode}</div>
                    </TableCell>
                    <TableCell className="text-xs">{doc.documentType}</TableCell>
                    <TableCell>{doc.title}</TableCell>
                    <TableCell>{formatDate(doc.issueDate)}</TableCell>
                    <TableCell>
                      <Badge variant={statusBadgeVariant(doc.status)}>
                        {formatStatusLabel(doc.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">{doc.generatedBy?.email || "—"}</TableCell>
                    <TableCell className="space-x-1 whitespace-nowrap">
                      <Button size="sm" variant="ghost" onClick={() => void openPdf(doc.id)}>
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void openPdf(doc.id, true)}
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Send to employee"
                        loading={sendingId === doc.id}
                        onClick={() => void sendToEmployee(doc.id)}
                      >
                        <Mail className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
