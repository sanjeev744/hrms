"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchJson, ApiError } from "@/lib/api-client";
import { REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type Option = { id: number; name: string; departmentId?: number | null };

const emptyForm = {
  firstName: "",
  lastName: "",
  email: "",
  personalEmail: "",
  mobile: "",
  joiningDate: "",
  relievingDate: "",
  departmentId: "",
  designationId: "",
  employmentType: "FULL_TIME",
  employmentStatus: "ACTIVE",
  workLocation: "",
  gender: "",
  dateOfBirth: "",
  currentAddress: "",
  password: "",
};

export default function NewEmployeePage() {
  const router = useRouter();
  const [form, setForm] = useState(emptyForm);
  const [departments, setDepartments] = useState<Option[]>([]);
  const [designations, setDesignations] = useState<Option[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [deps, des] = await Promise.all([
          fetchJson<Option[] | { items?: Option[]; departments?: Option[] }>(
            "/api/departments",
            { cacheTtlMs: REF_CACHE_TTL_MS }
          ),
          fetchJson<Option[] | { items?: Option[]; designations?: Option[] }>(
            "/api/designations",
            { cacheTtlMs: REF_CACHE_TTL_MS }
          ),
        ]);
        setDepartments(Array.isArray(deps) ? deps : deps.items || deps.departments || []);
        setDesignations(Array.isArray(des) ? des : des.items || des.designations || []);
      } catch {
        /* optional */
      }
    })();
  }, []);

  function setField(key: keyof typeof emptyForm, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const filteredDesignations = form.departmentId
    ? designations.filter(
        (d) => !d.departmentId || String(d.departmentId) === form.departmentId
      )
    : designations;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const payload = {
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email,
        personalEmail: form.personalEmail.trim() || null,
        mobile: form.mobile || null,
        joiningDate: form.joiningDate,
        relievingDate: form.relievingDate || null,
        departmentId: form.departmentId ? Number(form.departmentId) : null,
        designationId: form.designationId ? Number(form.designationId) : null,
        employmentType: form.employmentType,
        employmentStatus: form.employmentStatus,
        workLocation: form.workLocation || null,
        gender: form.gender || null,
        dateOfBirth: form.dateOfBirth || null,
        currentAddress: form.currentAddress || null,
        password: form.password || undefined,
      };
      const created = await fetchJson<{ id: number }>("/api/employees", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      router.push(`/employees/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create employee");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Add employee</h2>
          <p className="text-sm text-slate-500">Create a new employee account and profile.</p>
        </div>
        <Link href="/employees">
          <Button type="button" variant="secondary">
            Cancel
          </Button>
        </Link>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Basic information</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="firstName">First name</Label>
            <Input
              id="firstName"
              required
              value={form.firstName}
              onChange={(e) => setField("firstName", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="lastName">Last name</Label>
            <Input
              id="lastName"
              required
              value={form.lastName}
              onChange={(e) => setField("lastName", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="email">Work email</Label>
            <Input
              id="email"
              type="email"
              required
              value={form.email}
              onChange={(e) => setField("email", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="personalEmail">Personal email</Label>
            <Input
              id="personalEmail"
              type="email"
              value={form.personalEmail}
              onChange={(e) => setField("personalEmail", e.target.value)}
              placeholder="name@gmail.com"
            />
          </div>
          <div>
            <Label htmlFor="mobile">Mobile</Label>
            <Input
              id="mobile"
              value={form.mobile}
              onChange={(e) => setField("mobile", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="joiningDate">Joining date</Label>
            <Input
              id="joiningDate"
              type="date"
              required
              value={form.joiningDate}
              onChange={(e) => setField("joiningDate", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="relievingDate">Relieving date</Label>
            <Input
              id="relievingDate"
              type="date"
              value={form.relievingDate}
              onChange={(e) => {
                const value = e.target.value;
                setForm((prev) => ({
                  ...prev,
                  relievingDate: value,
                  employmentStatus: value ? "INACTIVE" : prev.employmentStatus,
                }));
              }}
            />
            <p className="mt-1 text-xs text-slate-500">
              Setting a relieving date marks the employee Inactive and disables login.
            </p>
          </div>
          <div>
            <Label htmlFor="dateOfBirth">Date of birth</Label>
            <Input
              id="dateOfBirth"
              type="date"
              value={form.dateOfBirth}
              onChange={(e) => setField("dateOfBirth", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="gender">Gender</Label>
            <Select
              id="gender"
              value={form.gender}
              onChange={(e) => setField("gender", e.target.value)}
            >
              <option value="">Select</option>
              <option value="MALE">Male</option>
              <option value="FEMALE">Female</option>
              <option value="OTHER">Other</option>
              <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="password">Temporary password</Label>
            <Input
              id="password"
              type="password"
              placeholder="Optional — auto if blank"
              value={form.password}
              onChange={(e) => setField("password", e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Employment</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="departmentId">Department</Label>
            <Select
              id="departmentId"
              value={form.departmentId}
              onChange={(e) => {
                setField("departmentId", e.target.value);
                setField("designationId", "");
              }}
            >
              <option value="">Select department</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="designationId">Designation</Label>
            <Select
              id="designationId"
              value={form.designationId}
              onChange={(e) => setField("designationId", e.target.value)}
            >
              <option value="">Select designation</option>
              {filteredDesignations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="employmentType">Employment type</Label>
            <Select
              id="employmentType"
              value={form.employmentType}
              onChange={(e) => setField("employmentType", e.target.value)}
            >
              <option value="FULL_TIME">Full time</option>
              <option value="PART_TIME">Part time</option>
              <option value="CONTRACT">Contract</option>
              <option value="INTERN">Intern</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="employmentStatus">Status</Label>
            <Select
              id="employmentStatus"
              value={form.employmentStatus}
              onChange={(e) => setField("employmentStatus", e.target.value)}
            >
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="workLocation">Work location</Label>
            <Input
              id="workLocation"
              value={form.workLocation}
              onChange={(e) => setField("workLocation", e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="currentAddress">Current address</Label>
            <Textarea
              id="currentAddress"
              value={form.currentAddress}
              onChange={(e) => setField("currentAddress", e.target.value)}
            />
          </div>
        </CardContent>
        <CardFooter>
          <Button type="submit" loading={loading}>
            Create employee
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}
