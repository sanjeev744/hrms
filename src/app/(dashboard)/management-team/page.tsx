"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Network, Search } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS } from "@/lib/client-cache";
import { formatDate, fullName, roleLabel } from "@/lib/utils";
import { useSession } from "@/hooks/use-session";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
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
  user?: { role?: { name?: string } | null } | null;
  _count?: { reportees?: number };
};

const MANAGEMENT_DESIGNATIONS = new Set(
  [
    "Team Leader",
    "Team Lead",
    "Project Manager",
    "HR Manager",
    "HR Executive",
    "Senior Developer",
    "Senior Designer",
    "Senior Software Engineer",
  ].map((n) => n.toLowerCase())
);

function isManagementMember(row: EmployeeRow) {
  const roleName = row.user?.role?.name || "";
  if (roleName === "HR_MANAGER" || roleName === "SUPER_ADMIN") return true;
  const des = (row.designation?.name || "").toLowerCase();
  if (des && MANAGEMENT_DESIGNATIONS.has(des)) return true;
  if ((row._count?.reportees || 0) > 0) return true;
  return false;
}

export default function ManagementTeamPage() {
  const { user } = useSession();
  const [items, setItems] = useState<EmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const canAccess = user?.role === "SUPER_ADMIN" || user?.role === "HR_MANAGER";

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJson<{ items?: EmployeeRow[]; employees?: EmployeeRow[] }>(
        "/api/employees?status=ACTIVE&pageSize=200&includeSuperAdmin=1",
        { cacheTtlMs: LIST_CACHE_TTL_MS }
      );
      const list = data.items || data.employees || [];
      setItems(list.filter(isManagementMember));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load management team");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!canAccess) return;
    void load();
  }, [canAccess, load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((row) => {
      const name = fullName(row.firstName, row.lastName).toLowerCase();
      return (
        name.includes(q) ||
        row.employeeCode.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        (row.designation?.name || "").toLowerCase().includes(q) ||
        (row.department?.name || "").toLowerCase().includes(q)
      );
    });
  }, [items, search]);

  if (user && !canAccess) {
    return <Alert variant="error">Only Super Admin and HR Manager can view Management Team.</Alert>;
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Network className="h-5 w-5" />
            </div>
            <div>
              <CardTitle>Management Team</CardTitle>
              <p className="text-sm text-slate-500">
                Leaders and managers — Team Leaders, Project Managers, HR, and reporting managers.
              </p>
            </div>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              className="pl-9"
              placeholder="Search name, code, role…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {error ? (
            <div className="p-5">
              <Alert variant="error">{error}</Alert>
            </div>
          ) : null}
          {loading ? (
            <div className="p-8">
              <PageLoader />
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="No management team members found"
                description="Active employees with management designations or reportees will appear here."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Designation</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>User role</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Link
                        href={`/employees/${row.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {fullName(row.firstName, row.lastName)}
                      </Link>
                      <div className="text-xs text-slate-500">
                        {row.employeeCode} · {row.email}
                      </div>
                    </TableCell>
                    <TableCell>{row.designation?.name || "—"}</TableCell>
                    <TableCell>{row.department?.name || "—"}</TableCell>
                    <TableCell>
                      {row.user?.role?.name ? roleLabel(row.user.role.name) : "—"}
                    </TableCell>
                    <TableCell>{formatDate(row.joiningDate)}</TableCell>
                    <TableCell>
                      <Badge variant={statusBadgeVariant(row.employmentStatus)}>
                        {formatStatusLabel(row.employmentStatus)}
                      </Badge>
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
