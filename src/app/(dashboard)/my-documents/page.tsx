"use client";

import { useEffect, useState } from "react";
import { Download, Eye } from "lucide-react";
import { fetchJson, fetchBlob, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS } from "@/lib/client-cache";
import { useSession } from "@/hooks/use-session";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";

export default function MyDocumentsPage() {
  const { user } = useSession();
  const [items, setItems] = useState<any[]>([]);
  const [generated, setGenerated] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.employeeId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    Promise.all([
      fetchJson<any[]>(`/api/employees/${user.employeeId}/documents`, {
        cacheTtlMs: LIST_CACHE_TTL_MS,
      }).catch(() => []),
      fetchJson<{ items: any[] }>("/api/document-generator/documents", {
        cacheTtlMs: LIST_CACHE_TTL_MS,
      }).catch(() => ({ items: [] })),
    ])
      .then(([docs, gen]) => {
        setItems(docs);
        setGenerated(gen.items || []);
      })
      .finally(() => setLoading(false));
  }, [user?.employeeId]);

  async function openGenerated(id: number, download = false) {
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
      setError(err instanceof ApiError ? err.message : "Download failed");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">My Documents</h1>
        <p className="text-sm text-muted-foreground">Employment documents shared with you</p>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Personal / KYC documents</CardTitle>
          <p className="text-sm text-slate-500">
            PAN, Aadhaar, education, experience, and other files shared by HR.
          </p>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Spinner />
          ) : items.length === 0 ? (
            <EmptyState title="No personal documents yet" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Uploaded</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((doc) => (
                  <TableRow key={doc.id}>
                    <TableCell className="font-medium">{doc.title}</TableCell>
                    <TableCell>{doc.category}</TableCell>
                    <TableCell>{formatDate(doc.createdAt)}</TableCell>
                    <TableCell>
                      <a
                        href={`/api/employees/${user?.employeeId}/documents/${doc.id}/download`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button size="sm" variant="secondary">
                          <Download className="h-4 w-4" />
                          Download
                        </Button>
                      </a>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Official letters & certificates</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Spinner />
          ) : generated.length === 0 ? (
            <EmptyState title="No shared letters yet" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Issue date</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {generated.map((doc) => (
                  <TableRow key={doc.id}>
                    <TableCell className="font-medium">{doc.title}</TableCell>
                    <TableCell className="text-xs">{doc.documentType}</TableCell>
                    <TableCell>{formatDate(doc.issueDate)}</TableCell>
                    <TableCell className="space-x-1">
                      <Button size="sm" variant="secondary" onClick={() => void openGenerated(doc.id)}>
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void openGenerated(doc.id, true)}
                      >
                        <Download className="h-4 w-4" />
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
