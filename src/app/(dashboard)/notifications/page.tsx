"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, Cake, PartyPopper, Search } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { LIST_CACHE_TTL_MS } from "@/lib/client-cache";
import { formatDate, fullName, getInitials } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageLoader } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

type Notification = {
  id: number;
  title: string;
  message: string;
  type: string;
  link?: string | null;
  isRead: boolean;
  createdAt: string;
  relatedEmployee?: {
    id: number;
    firstName: string;
    lastName: string;
    profileImage?: string | null;
    department?: { name: string } | null;
  } | null;
};

const FILTERS = [
  { key: "", label: "All" },
  { key: "UNREAD", label: "Unread" },
  { key: "BIRTHDAY", label: "Birthdays" },
  { key: "ANNIVERSARY", label: "Anniversaries" },
  { key: "LEAVE", label: "Leave" },
  { key: "PAYROLL", label: "Payroll" },
  { key: "ANNOUNCEMENT", label: "Announcements" },
];

export default function NotificationsPage() {
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [filter, setFilter] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [unreadCount, setUnreadCount] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filter === "UNREAD") params.set("unread", "true");
      else if (filter) params.set("type", filter);
      if (q) params.set("q", q);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      params.set("pageSize", "50");

      const data = await fetchJson<{
        items?: Notification[];
        unreadCount?: number;
      }>(`/api/notifications?${params}`, { cacheTtlMs: LIST_CACHE_TTL_MS });
      setItems(data.items || []);
      setUnreadCount(data.unreadCount || 0);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load notifications");
    } finally {
      setLoading(false);
    }
  }, [filter, q, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  async function markRead(id: number) {
    try {
      await fetchJson("/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ id, isRead: true }),
      });
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      /* ignore */
    }
  }

  async function markAllRead() {
    setActing(true);
    try {
      await fetchJson("/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ markAll: true }),
      });
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to mark all as read");
    } finally {
      setActing(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Notifications</h2>
          <p className="text-sm text-slate-500">
            {unreadCount ? `${unreadCount} unread` : "You are all caught up."}
          </p>
        </div>
        {unreadCount > 0 ? (
          <Button variant="secondary" loading={acting} onClick={() => void markAllRead()}>
            Mark all as read
          </Button>
        ) : null}
      </div>

      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button
                key={f.key || "all"}
                type="button"
                onClick={() => setFilter(f.key)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-xs font-medium transition",
                  filter === f.key
                    ? "bg-primary text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="grid gap-2 md:grid-cols-[1fr_auto_auto_auto]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                className="pl-9"
                placeholder="Search notifications..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void load()}
              />
            </div>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            <Button variant="secondary" onClick={() => void load()}>
              Apply
            </Button>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <PageLoader />
      ) : error ? (
        <Alert variant="error">{error}</Alert>
      ) : items.length === 0 ? (
        <EmptyState icon={Bell} title="No notifications" description="Updates will appear here." />
      ) : (
        <div className="space-y-2">
          {items.map((n) => {
            const emp = n.relatedEmployee;
            const icon =
              n.type.startsWith("BIRTHDAY") ? (
                <Cake className="h-4 w-4 text-rose-500" />
              ) : n.type.startsWith("ANNIVERSARY") ? (
                <PartyPopper className="h-4 w-4 text-amber-500" />
              ) : (
                <Bell className="h-4 w-4 text-primary" />
              );
            return (
              <Card
                key={n.id}
                className={n.isRead ? "opacity-90" : "border-primary/20 bg-primary/[0.02]"}
              >
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 gap-3">
                    {emp?.profileImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={
                          emp.profileImage.startsWith("/") || emp.profileImage.startsWith("http")
                            ? emp.profileImage
                            : `/api/files/${emp.profileImage}`
                        }
                        alt=""
                        className="h-10 w-10 rounded-full object-cover"
                      />
                    ) : emp ? (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
                        {getInitials(emp.firstName, emp.lastName)}
                      </div>
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100">
                        {icon}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium text-slate-900">{n.title}</p>
                        {!n.isRead ? <Badge variant="primary">New</Badge> : null}
                        <Badge variant="muted">{n.type}</Badge>
                      </div>
                      <p className="mt-1 text-sm text-slate-600">{n.message}</p>
                      {emp ? (
                        <p className="mt-1 text-xs text-slate-400">
                          {fullName(emp.firstName, emp.lastName)}
                          {emp.department?.name ? ` · ${emp.department.name}` : ""}
                        </p>
                      ) : null}
                      <p className="mt-2 text-xs text-slate-400">{formatDate(n.createdAt, true)}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {n.link ? (
                      <Link href={n.link} onClick={() => void markRead(n.id)}>
                        <Button size="sm" variant="secondary">
                          Open
                        </Button>
                      </Link>
                    ) : null}
                    {!n.isRead ? (
                      <Button size="sm" variant="ghost" onClick={() => void markRead(n.id)}>
                        Mark read
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
