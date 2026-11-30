"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { formatDate, fullName } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type LateRow = {
  id: number;
  date: string;
  checkInAt: string;
  officeStartTime: string;
  lateMinutes: number;
  thresholdMinutes: number;
  usedRelaxation: boolean;
  convertedToShortLeave: boolean;
  employee?: { firstName: string; lastName: string; employeeCode: string };
};

export function LateArrivalsPanel({ isHr }: { isHr: boolean }) {
  const [items, setItems] = useState<LateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJson<{ items: LateRow[] }>("/api/leaves/late?pageSize=50");
      setItems(data.items || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load late arrivals");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">Late arrivals</h3>
        <p className="text-sm text-slate-500">
          Arrival more than 15 minutes after office start uses one monthly relaxation; further
          lates convert to short leave.
        </p>
      </div>
      {error ? <Alert variant="error">{error}</Alert> : null}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Late arrival records</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center gap-2 p-5 text-sm text-muted-foreground">
              <Spinner /> Loading…
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {isHr ? <TableHead>Employee</TableHead> : null}
                  <TableHead>Date</TableHead>
                  <TableHead>Office start</TableHead>
                  <TableHead>Late (min)</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={isHr ? 5 : 4} className="text-slate-500">
                      No late arrivals recorded.
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((row) => (
                    <TableRow key={row.id}>
                      {isHr ? (
                        <TableCell>
                          {row.employee
                            ? `${row.employee.employeeCode} · ${fullName(
                                row.employee.firstName,
                                row.employee.lastName
                              )}`
                            : "—"}
                        </TableCell>
                      ) : null}
                      <TableCell>{formatDate(row.date)}</TableCell>
                      <TableCell>{row.officeStartTime}</TableCell>
                      <TableCell>
                        {row.lateMinutes} (threshold {row.thresholdMinutes})
                      </TableCell>
                      <TableCell>
                        {row.usedRelaxation ? (
                          <Badge variant="warning">Relaxation used</Badge>
                        ) : row.convertedToShortLeave ? (
                          <Badge variant="danger">Counted as short leave</Badge>
                        ) : (
                          <Badge>Recorded</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
