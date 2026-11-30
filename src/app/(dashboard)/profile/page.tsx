"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { useSession } from "@/hooks/use-session";
import { formatDate, fullName, getInitials, roleLabel } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageLoader } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

type Profile = {
  id?: number;
  firstName?: string | null;
  lastName?: string | null;
  email?: string;
  mobile?: string | null;
  employeeCode?: string | null;
  joiningDate?: string | null;
  workLocation?: string | null;
  currentAddress?: string | null;
  department?: { name: string } | null;
  designation?: { name: string } | null;
};

type MeResponse = Profile & {
  employee?: Profile | null;
};

export default function ProfilePage() {
  const { user, loading: sessionLoading, refresh } = useSession();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    mobile: "",
    currentAddress: "",
  });

  useEffect(() => {
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchJson<MeResponse>("/api/auth/me?include=employee");
        const emp = data.employee || data;
        const p: Profile = {
          id: emp.id,
          firstName: emp.firstName ?? data.firstName,
          lastName: emp.lastName ?? data.lastName,
          email: data.email || emp.email,
          mobile: emp.mobile,
          employeeCode: emp.employeeCode,
          joiningDate: emp.joiningDate,
          workLocation: emp.workLocation,
          currentAddress: emp.currentAddress,
          department: emp.department,
          designation: emp.designation,
        };
        setProfile(p);
        setForm({
          firstName: p.firstName || "",
          lastName: p.lastName || "",
          mobile: p.mobile || "",
          currentAddress: p.currentAddress || "",
        });
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load profile");
        if (user) {
          setProfile({
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            employeeCode: user.employeeCode,
          });
          setForm({
            firstName: user.firstName || "",
            lastName: user.lastName || "",
            mobile: "",
            currentAddress: "",
          });
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [user]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!user?.employeeId && !profile?.id) {
      setError("No employee profile linked to this account.");
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const id = user?.employeeId || profile?.id;
      await fetchJson(`/api/employees/${id}`, {
        method: "PUT",
        body: JSON.stringify({
          firstName: form.firstName,
          lastName: form.lastName,
          mobile: form.mobile,
          currentAddress: form.currentAddress,
        }),
      });
      setSuccess("Profile updated.");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update profile");
    } finally {
      setSaving(false);
    }
  }

  if (!user && !sessionLoading) return <Alert variant="error">Please sign in again.</Alert>;

  if (sessionLoading || (loading && !user)) {
    return (
      <div className="mx-auto max-w-3xl space-y-4" aria-busy="true">
        <div className="h-28 animate-pulse rounded-2xl bg-slate-100" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    );
  }

  if (!user) return <Alert variant="error">Please sign in again.</Alert>;

  const name = fullName(form.firstName || user.firstName, form.lastName || user.lastName);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {loading ? <PageLoader /> : null}
      <Card>
        <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-lg font-semibold text-primary">
            {getInitials(form.firstName || user.firstName, form.lastName || user.lastName)}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-semibold text-slate-900">
              {name === "—" ? user.email : name}
            </h2>
            <p className="text-sm text-slate-500">{profile?.email || user.email}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Badge variant="primary">{roleLabel(user.role)}</Badge>
              {profile?.employeeCode || user.employeeCode ? (
                <Badge variant="muted">{profile?.employeeCode || user.employeeCode}</Badge>
              ) : null}
            </div>
          </div>
          <Link href="/change-password">
            <Button variant="secondary">
              <KeyRound className="h-4 w-4" />
              Change password
            </Button>
          </Link>
        </CardContent>
      </Card>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}

      <form onSubmit={onSave}>
        <Card>
          <CardHeader>
            <CardTitle>Profile details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>First name</Label>
              <Input
                value={form.firstName}
                onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))}
                disabled={user.role === "EMPLOYEE"}
              />
            </div>
            <div>
              <Label>Last name</Label>
              <Input
                value={form.lastName}
                onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))}
                disabled={user.role === "EMPLOYEE"}
              />
            </div>
            <div>
              <Label>Email</Label>
              <Input value={profile?.email || user.email} disabled />
            </div>
            <div>
              <Label>User role</Label>
              <Input value={roleLabel(user.role)} disabled />
            </div>
            <div>
              <Label>Mobile</Label>
              <Input
                value={form.mobile}
                onChange={(e) => setForm((f) => ({ ...f, mobile: e.target.value }))}
              />
            </div>
            <div>
              <Label>Department</Label>
              <Input value={profile?.department?.name || "—"} disabled />
            </div>
            <div>
              <Label>Designation</Label>
              <Input value={profile?.designation?.name || "—"} disabled />
            </div>
            <div>
              <Label>Joining date</Label>
              <Input value={formatDate(profile?.joiningDate)} disabled />
            </div>
            <div>
              <Label>Work location</Label>
              <Input value={profile?.workLocation || "—"} disabled />
            </div>
            <div className="sm:col-span-2">
              <Label>Current address</Label>
              <Textarea
                value={form.currentAddress}
                onChange={(e) => setForm((f) => ({ ...f, currentAddress: e.target.value }))}
              />
            </div>
          </CardContent>
          <CardFooter>
            <Button type="submit" loading={saving}>
              Save profile
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}
