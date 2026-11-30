"use client";

import { useEffect, useState } from "react";
import { Download, Plus, Search } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { useSession } from "@/hooks/use-session";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";

export default function DocumentsPage() {
  const { user } = useSession();
  const canUpload = user?.role === "SUPER_ADMIN" || user?.role === "HR_MANAGER";
  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: "",
    categoryId: "",
    visibility: "ALL_EMPLOYEES",
    file: null as File | null,
  });

  async function load() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      setItems(
        await fetchJson(`/api/company-documents?${params}`, {
          cacheTtlMs: LIST_CACHE_TTL_MS,
        })
      );
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.all([
      load(),
      fetchJson<any[]>("/api/document-categories", {
        cacheTtlMs: REF_CACHE_TTL_MS,
      })
        .then(setCategories)
        .catch(() => setCategories([])),
    ]);
  }, []);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!form.file) return;
    setError(null);
    const data = new FormData();
    data.append("title", form.title);
    data.append("visibility", form.visibility);
    if (form.categoryId) data.append("categoryId", form.categoryId);
    data.append("file", form.file);
    try {
      await fetchJson("/api/company-documents", { method: "POST", body: data });
      setOpen(false);
      setForm({ title: "", categoryId: "", visibility: "ALL_EMPLOYEES", file: null });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Upload failed");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Company Documents</h1>
          <p className="text-sm text-muted-foreground">Policies, handbooks, and shared files</p>
        </div>
        {canUpload ? (
          <Button onClick={() => setOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Upload
          </Button>
        ) : null}
      </div>

      <Card>
        <CardContent className="flex gap-2 p-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              className="pl-9"
              placeholder="Search documents..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && load()}
            />
          </div>
          <Button variant="secondary" onClick={() => load()}>
            Search
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Library</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Spinner />
          ) : items.length === 0 ? (
            <EmptyState title="No documents" description="Upload company documents to share with employees." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Visibility</TableHead>
                  <TableHead>Uploaded</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((doc) => (
                  <TableRow key={doc.id}>
                    <TableCell className="font-medium">{doc.title}</TableCell>
                    <TableCell>{doc.category?.name || "—"}</TableCell>
                    <TableCell>
                      <Badge>{doc.visibility.replaceAll("_", " ")}</Badge>
                    </TableCell>
                    <TableCell>{formatDate(doc.createdAt)}</TableCell>
                    <TableCell>
                      <a href={`/api/company-documents/${doc.id}/download`}>
                        <Button size="sm" variant="secondary">
                          <Download className="h-4 w-4" />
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

      <Modal open={open} onClose={() => setOpen(false)} title="Upload company document">
        <form onSubmit={upload} className="space-y-3">
          {error ? <Alert variant="error">{error}</Alert> : null}
          <div>
            <Label>Title</Label>
            <Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div>
            <Label>Category</Label>
            <Select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
              <option value="">Select</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Visibility</Label>
            <Select value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })}>
              <option value="ALL_EMPLOYEES">All employees</option>
              <option value="HR_AND_ADMIN">HR and Admin</option>
              <option value="SELECTED_DEPARTMENTS">Selected departments</option>
              <option value="PRIVATE">Private</option>
            </Select>
          </div>
          <div>
            <Label>File</Label>
            <Input
              type="file"
              required
              accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
              onChange={(e) => setForm({ ...form, file: e.target.files?.[0] || null })}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Upload</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
