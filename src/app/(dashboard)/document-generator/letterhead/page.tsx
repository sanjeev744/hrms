"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Save } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { useSession } from "@/hooks/use-session";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

type Letterhead = {
  id: number;
  companyName: string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  registrationInfo?: string | null;
  footerText?: string | null;
  confidentialityNote?: string | null;
  primaryColor: string;
  logoPath?: string | null;
};

export default function LetterheadPage() {
  const { user } = useSession();
  const [form, setForm] = useState<Letterhead | null>(null);
  const [logo, setLogo] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void fetchJson<Letterhead>("/api/document-generator/letterhead")
      .then(setForm)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, []);

  if (user && user.role !== "SUPER_ADMIN") {
    return <Alert variant="error">Only Super Admin can configure letterhead.</Alert>;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const data = new FormData();
      data.append("companyName", form.companyName);
      data.append("addressLine1", form.addressLine1 || "");
      data.append("addressLine2", form.addressLine2 || "");
      data.append("phone", form.phone || "");
      data.append("email", form.email || "");
      data.append("website", form.website || "");
      data.append("registrationInfo", form.registrationInfo || "");
      data.append("footerText", form.footerText || "");
      data.append("confidentialityNote", form.confidentialityNote || "");
      data.append("primaryColor", form.primaryColor || "#0f766e");
      if (logo) data.append("logo", logo);
      const updated = await fetchJson<Letterhead>("/api/document-generator/letterhead", {
        method: "PUT",
        body: data,
      });
      setForm(updated);
      setLogo(null);
      setMessage("Letterhead saved");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  if (loading || !form) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Company Letterhead</h1>
          <p className="text-sm text-muted-foreground">
            Header and footer applied to all generated employee documents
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

      <form onSubmit={save} className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Header details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Company name</Label>
              <Input
                required
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Address</Label>
              <Textarea
                value={form.addressLine1 || ""}
                onChange={(e) => setForm({ ...form, addressLine1: e.target.value })}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Phone</Label>
                <Input
                  value={form.phone || ""}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Email</Label>
                <Input
                  value={form.email || ""}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Website</Label>
                <Input
                  value={form.website || ""}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Registration info</Label>
                <Input
                  value={form.registrationInfo || ""}
                  onChange={(e) => setForm({ ...form, registrationInfo: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Logo</Label>
              <Input type="file" accept="image/*" onChange={(e) => setLogo(e.target.files?.[0] || null)} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Footer</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Footer text</Label>
              <Textarea
                className="min-h-[120px]"
                value={form.footerText || ""}
                onChange={(e) => setForm({ ...form, footerText: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Confidentiality note</Label>
              <Input
                value={form.confidentialityNote || ""}
                onChange={(e) => setForm({ ...form, confidentialityNote: e.target.value })}
              />
            </div>
            <Button type="submit" disabled={saving}>
              <Save className="mr-2 h-4 w-4" />
              Save letterhead
            </Button>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
