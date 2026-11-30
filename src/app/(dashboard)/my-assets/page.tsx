"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Package } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS } from "@/lib/client-cache";
import { useSession } from "@/hooks/use-session";
import { formatDate } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, formatStatusLabel, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageLoader } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type MyAsset = {
  id: number;
  assetCode: string;
  name: string;
  brand?: string | null;
  model?: string | null;
  status: string;
  category: { name: string; code: string };
  systemConfiguration?: {
    processor?: string | null;
    ramCapacity?: string | null;
    ssdCapacity?: string | null;
    storageType?: string | null;
    storageCapacity?: string | null;
    operatingSystem?: string | null;
  } | null;
  assignment?: {
    assignedAt: string;
    expectedReturnAt?: string | null;
    conditionAtAssign: string;
    status: string;
    accessories?: string | null;
  };
};

export default function MyAssetsPage() {
  const { user } = useSession();
  const [items, setItems] = useState<MyAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user?.employeeId && user?.role === "EMPLOYEE") {
      setLoading(false);
      setError("No employee profile linked to your account.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      // Employees: /api/assets returns own assignments.
      // HR viewing own assets: pass employeeId when available.
      const url =
        user?.role === "EMPLOYEE" || !user?.employeeId
          ? "/api/assets"
          : `/api/assets?employeeId=${user.employeeId}&activeOnly=1`;
      const data = await fetchJson<{ items: MyAsset[] }>(url, {
        cacheTtlMs: LIST_CACHE_TTL_MS,
      });
      setItems(data.items || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load assigned assets");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">My Assigned Assets</h2>
        <p className="text-sm text-slate-500">
          Equipment currently issued to you. Contact HR/IT for returns or transfers.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Package className="h-5 w-5 text-teal-700" />
            Active assignments
          </CardTitle>
        </CardHeader>
        <CardContent>
          {error ? <Alert variant="error">{error}</Alert> : null}
          {loading ? <PageLoader /> : null}
          {!loading && items.length === 0 ? (
            <EmptyState
              title="No assets assigned"
              description="When HR assigns equipment to you, it will appear here."
            />
          ) : null}
          {!loading && items.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Asset ID</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Brand / Model</TableHead>
                    <TableHead>Configuration</TableHead>
                    <TableHead>Assigned</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const cfg = item.systemConfiguration;
                    const configLabel = cfg
                      ? [cfg.processor, cfg.ramCapacity, cfg.ssdCapacity, cfg.storageType, cfg.operatingSystem]
                          .filter(Boolean)
                          .join(" · ")
                      : "—";
                    return (
                      <TableRow key={item.id}>
                        <TableCell className="font-medium">{item.assetCode}</TableCell>
                        <TableCell>{item.name}</TableCell>
                        <TableCell>{item.category.name}</TableCell>
                        <TableCell>
                          {[item.brand, item.model].filter(Boolean).join(" / ") || "—"}
                        </TableCell>
                        <TableCell className="max-w-xs text-xs text-slate-600">
                          {configLabel}
                        </TableCell>
                        <TableCell>
                          {item.assignment?.assignedAt
                            ? formatDate(item.assignment.assignedAt)
                            : "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusBadgeVariant(item.status)}>
                            {formatStatusLabel(item.status)}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : null}
          {user?.role !== "EMPLOYEE" ? (
            <div className="mt-4">
              <Link href="/assets">
                <Button variant="secondary">Open IT Assets module</Button>
              </Link>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
