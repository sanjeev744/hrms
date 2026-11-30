"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Plus, Save } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { useSession } from "@/hooks/use-session";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { plainToHtml, htmlToPlain } from "@/lib/rich-text";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Template = {
  id: number;
  code: string;
  name: string;
  category: string;
  content: string;
  version: number;
  isSystem: boolean;
  isActive: boolean;
  description?: string | null;
  _count?: { versions: number; documents: number };
};

export default function DocumentTemplatesPage() {
  const { user } = useSession();
  const canEdit = user?.role === "SUPER_ADMIN" || user?.role === "HR_MANAGER";
  const [items, setItems] = useState<Template[]>([]);
  const [selected, setSelected] = useState<Template | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", content: "", changeNote: "" });
  const [createForm, setCreateForm] = useState({
    code: "",
    name: "",
    category: "CUSTOM",
    content: "",
  });

  async function load() {
    setLoading(true);
    try {
      setItems(await fetchJson<Template[]>("/api/document-generator/templates"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load templates");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function openEdit(tpl: Template) {
    setSelected(tpl);
    setForm({ name: tpl.name, content: plainToHtml(tpl.content), changeNote: "" });
    setMessage(null);
    setError(null);
  }

  async function saveTemplate() {
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await fetchJson<Template>(`/api/document-generator/templates/${selected.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: form.name,
          content: form.content,
          changeNote: form.changeNote || "Updated from UI",
        }),
      });
      setMessage(`Template saved (v${updated.version})`);
      setSelected(updated);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function createTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!htmlToPlain(createForm.content).trim()) {
      setError("Default content is required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/document-generator/templates", {
        method: "POST",
        body: JSON.stringify(createForm),
      });
      setCreateOpen(false);
      setCreateForm({ code: "", name: "", category: "CUSTOM", content: "" });
      setMessage("New document type created");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Create failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Document Templates</h1>
          <p className="text-sm text-muted-foreground">
            Predefined backend templates with version history and placeholders
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/document-generator">
            <Button variant="secondary">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Generator
            </Button>
          </Link>
          {canEdit ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Add type
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {message ? <Alert>{message}</Alert> : null}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>All templates</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Spinner />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Ver</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((tpl) => (
                    <TableRow key={tpl.id}>
                      <TableCell>
                        <div className="font-medium">{tpl.name}</div>
                        <div className="text-xs text-muted-foreground">{tpl.category}</div>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{tpl.code}</TableCell>
                      <TableCell>
                        <Badge>v{tpl.version}</Badge>
                      </TableCell>
                      <TableCell>
                        <Button size="sm" variant="secondary" onClick={() => openEdit(tpl)}>
                          Edit
                        </Button>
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
            <CardTitle>{selected ? `Edit: ${selected.name}` : "Select a template"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {!selected ? (
              <p className="text-sm text-muted-foreground">Choose a template to edit content.</p>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>Name</Label>
                  <Input
                    value={form.name}
                    disabled={!canEdit}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Content</Label>
                  <RichTextEditor
                    value={form.content}
                    disabled={!canEdit}
                    minHeight={320}
                    onChange={(html) => setForm((f) => ({ ...f, content: html }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Change note</Label>
                  <Input
                    value={form.changeNote}
                    disabled={!canEdit}
                    onChange={(e) => setForm((f) => ({ ...f, changeNote: e.target.value }))}
                    placeholder="What changed?"
                  />
                </div>
                {canEdit ? (
                  <Button onClick={() => void saveTemplate()} disabled={saving}>
                    <Save className="mr-2 h-4 w-4" />
                    Save template
                  </Button>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  Available placeholders: {"{{employee_name}}"}, {"{{employee_id}}"},{" "}
                  {"{{designation}}"}, {"{{department}}"}, {"{{joining_date}}"},{" "}
                  {"{{relieving_date}}"}, {"{{document_date}}"}, {"{{monthly_salary}}"},{" "}
                  {"{{company_name}}"}, {"{{hr_name}}"}, {"{{authorized_signatory}}"}
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add document type">
        <form className="space-y-4" onSubmit={createTemplate}>
          <div className="space-y-2">
            <Label>Code</Label>
            <Input
              required
              value={createForm.code}
              onChange={(e) => setCreateForm((f) => ({ ...f, code: e.target.value }))}
              placeholder="e.g. TRANSFER_LETTER"
            />
          </div>
          <div className="space-y-2">
            <Label>Name</Label>
            <Input
              required
              value={createForm.name}
              onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label>Category</Label>
            <Select
              value={createForm.category}
              onChange={(e) => setCreateForm((f) => ({ ...f, category: e.target.value }))}
            >
              <option value="LETTER">Letter</option>
              <option value="CERTIFICATE">Certificate</option>
              <option value="PAYSLIP">Payslip</option>
              <option value="CUSTOM">Custom</option>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Default content</Label>
            <RichTextEditor
              value={createForm.content}
              minHeight={180}
              onChange={(html) => setCreateForm((f) => ({ ...f, content: html }))}
            />
          </div>
          <Button type="submit" disabled={saving}>
            Create
          </Button>
        </form>
      </Modal>
    </div>
  );
}
