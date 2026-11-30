"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Pencil, Plus, Search, Users } from "lucide-react";
import { fetchJson, peekCachedJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";
import { formatDate, fullName } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { PageLoader } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type EmployeeRow = {
  id: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
  email: string;
  mobile?: string | null;
  employmentStatus: string;
  joiningDate: string;
  department?: { id: number; name: string } | null;
  designation?: { id: number; name: string } | null;
};

type Department = { id: number; name: string };

export default function EmployeesPage() {
  const [items, setItems] = useState<EmployeeRow[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  /** Default: Active employees only */
  const [status, setStatus] = useState("ACTIVE");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pageSize = 10;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const fromUrl = new URLSearchParams(window.location.search).get("status");
    // URL can override default (e.g. ?status=RESIGNED); omit param → Active
    if (fromUrl !== null) setStatus(fromUrl);
  }, []);

  const load = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    if (q) params.set("search", q);
    if (departmentId) params.set("departmentId", departmentId);
    if (status) params.set("status", status);
    const url = `/api/employees?${params}`;

    type EmpPayload = {
      items?: EmployeeRow[];
      employees?: EmployeeRow[];
      total?: number;
      pagination?: { total: number };
    };

    const cached = peekCachedJson<EmpPayload>(url);
    if (cached) {
      const list = cached.items || cached.employees || [];
      setItems(list);
      setTotal(cached.total ?? cached.pagination?.total ?? list.length);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await fetchJson<EmpPayload>(url, { cacheTtlMs: LIST_CACHE_TTL_MS });
      const list = data.items || data.employees || [];
      setItems(list);
      setTotal(data.total ?? data.pagination?.total ?? list.length);
    } catch (err) {
      if (!cached) {
        setError(err instanceof ApiError ? err.message : "Failed to load employees");
      }
    } finally {
      setLoading(false);
    }
  }, [page, q, departmentId, status]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    (async () => {
      try {
        const data = await fetchJson<Department[] | { items?: Department[]; departments?: Department[] }>(
          "/api/departments",
          { cacheTtlMs: REF_CACHE_TTL_MS }
        );
        setDepartments(Array.isArray(data) ? data : data.items || data.departments || []);
      } catch {
        /* optional */
      }
    })();
  }, []);

  function applySearch(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setQ(search.trim());
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Employee directory</h2>
          <p className="text-sm text-slate-500">Search, filter, and manage employee records.</p>
        </div>
        <Link href="/employees/new">
          <Button>
            <Plus className="h-4 w-4" />
            Add employee
          </Button>
        </Link>
      </div>

      <Card>
        <CardHeader className="flex-col items-stretch gap-3 sm:flex-row sm:items-center">
          <CardTitle className="sr-only">Filters</CardTitle>
          <form onSubmit={applySearch} className="flex flex-1 gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                className="pl-9"
                placeholder="Search name, email, code..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select
              value={departmentId}
              onChange={(e) => {
                setPage(1);
                setDepartmentId(e.target.value);
              }}
              className="sm:w-44"
            >
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
            <Select
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value);
              }}
              className="sm:w-40"
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="RESIGNED">Resigned</option>
              <option value="TERMINATED">Terminated</option>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <PageLoader />
          ) : error ? (
            <div className="p-5">
              <Alert variant="error">{error}</Alert>
            </div>
          ) : items.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={Users}
                title="No employees found"
                description="Try adjusting filters or add a new employee."
                action={
                  <Link href="/employees/new">
                    <Button size="sm">Add employee</Button>
                  </Link>
                }
              />
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Designation</TableHead>
                    <TableHead>Joined</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-24">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((emp) => (
                    <TableRow key={emp.id}>
                      <TableCell className="font-medium text-slate-900">
                        <Link href={`/employees/${emp.id}`} className="text-primary hover:underline">
                          {emp.employeeCode}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <div>
                          <Link
                            href={`/employees/${emp.id}`}
                            className="font-medium text-slate-900 hover:text-primary"
                          >
                            {fullName(emp.firstName, emp.lastName)}
                          </Link>
                          <p className="text-xs text-slate-500">{emp.email}</p>
                        </div>
                      </TableCell>
                      <TableCell>{emp.department?.name || "—"}</TableCell>
                      <TableCell>{emp.designation?.name || "—"}</TableCell>
                      <TableCell>{formatDate(emp.joiningDate)}</TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(emp.employmentStatus)}>
                          {formatStatusLabel(emp.employmentStatus)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Link href={`/employees/${emp.id}/edit`}>
                          <Button size="sm" variant="secondary" type="button">
                            <Pencil className="mr-1 h-3.5 w-3.5" />
                            Edit
                          </Button>
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="border-t border-slate-100 px-4">
                <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
