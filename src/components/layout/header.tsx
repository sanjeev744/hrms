"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Cake, CheckCheck, LogOut, Menu, PartyPopper, UserRound } from "lucide-react";
import { fetchJson } from "@/lib/api-client";
import { formatDate, fullName, getInitials, roleLabel } from "@/lib/utils";
import type { SessionUser } from "@/lib/session-options";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type NotificationItem = {
  id: number;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt: string;
  relatedEmployee?: {
    id: number;
    firstName: string;
    lastName: string;
    profileImage?: string | null;
  } | null;
};

function typeIcon(type: string) {
  if (type.startsWith("BIRTHDAY")) return <Cake className="h-4 w-4 text-rose-500" />;
  if (type.startsWith("ANNIVERSARY")) return <PartyPopper className="h-4 w-4 text-amber-500" />;
  return <Bell className="h-4 w-4 text-primary" />;
}

export function Header({
  title,
  user,
  onMenuClick,
}: {
  title: string;
  user: SessionUser;
  onMenuClick: () => void;
}) {
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [bellOpen, setBellOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async (withItems = true) => {
    try {
      const data = await fetchJson<{
        unreadCount?: number;
        items?: NotificationItem[];
      }>(`/api/notifications?pageSize=${withItems ? 8 : 1}`);
      setUnread(data.unreadCount || 0);
      if (withItems) setItems(data.items || []);
    } catch {
      /* ignore bell errors */
    }
  }, []);

  useEffect(() => {
    // Defer shell fetch so page content can paint first
    const start = window.setTimeout(() => void loadNotifications(false), 800);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadNotifications(bellOpen);
    }, 60000);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(id);
    };
  }, [loadNotifications, bellOpen]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
      if (!bellRef.current?.contains(e.target as Node)) setBellOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  async function markRead(id: number) {
    try {
      await fetchJson("/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ id, isRead: true }),
      });
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      setUnread((c) => Math.max(0, c - 1));
    } catch {
      /* ignore */
    }
  }

  async function markAllRead() {
    try {
      await fetchJson("/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ markAll: true }),
      });
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnread(0);
    } catch {
      /* ignore */
    }
  }

  async function logout() {
    setLoggingOut(true);
    try {
      await fetchJson("/api/auth/logout", { method: "POST", body: "{}" });
    } catch {
      /* still redirect */
    } finally {
      const [{ clearClientCache }, { clearSessionCache }] = await Promise.all([
        import("@/lib/client-cache"),
        import("@/hooks/session-context"),
      ]);
      clearClientCache();
      clearSessionCache();
      router.replace("/login");
      router.refresh();
    }
  }

  const displayName = fullName(user.firstName, user.lastName);
  const name = displayName === "—" ? user.email : displayName;

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenuClick} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </Button>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold text-slate-900">{title}</h1>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative" ref={bellRef}>
          <button
            type="button"
            onClick={() => {
              setBellOpen((v) => !v);
              setMenuOpen(false);
              void loadNotifications();
            }}
            className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
            aria-label="Notifications"
          >
            <Bell className="h-5 w-5" />
            {unread > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold text-white">
                {unread > 9 ? "9+" : unread}
              </span>
            ) : null}
          </button>

          {bellOpen ? (
            <div className="absolute right-0 mt-2 w-[min(100vw-2rem,380px)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2.5">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Notifications</p>
                  <p className="text-[11px] text-slate-500">
                    {unread ? `${unread} unread` : "All caught up"}
                  </p>
                </div>
                {unread > 0 ? (
                  <button
                    type="button"
                    onClick={() => void markAllRead()}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-primary hover:bg-primary/5"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Mark all read
                  </button>
                ) : null}
              </div>

              <div className="max-h-96 overflow-y-auto">
                {items.length === 0 ? (
                  <p className="px-4 py-8 text-center text-sm text-slate-500">No notifications yet</p>
                ) : (
                  items.map((n) => {
                    const emp = n.relatedEmployee;
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          if (!n.isRead) void markRead(n.id);
                        }}
                        className={cn(
                          "flex w-full gap-3 border-b border-slate-50 px-3 py-3 text-left hover:bg-slate-50",
                          !n.isRead && "bg-primary/[0.03]"
                        )}
                      >
                        <div className="mt-0.5 shrink-0">
                          {emp?.profileImage ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={
                                emp.profileImage.startsWith("/") || emp.profileImage.startsWith("http")
                                  ? emp.profileImage
                                  : `/api/files/${emp.profileImage}`
                              }
                              alt=""
                              className="h-9 w-9 rounded-full object-cover"
                            />
                          ) : (
                            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100">
                              {typeIcon(n.type)}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className={cn("truncate text-sm text-slate-900", !n.isRead && "font-semibold")}>
                              {n.title}
                            </p>
                            {!n.isRead ? (
                              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary" />
                            ) : null}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{n.message}</p>
                          <p className="mt-1 text-[11px] text-slate-400">{formatDate(n.createdAt, true)}</p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="border-t border-slate-100 bg-slate-50 px-3 py-2">
                <Link
                  href="/notifications"
                  onClick={() => setBellOpen(false)}
                  className="block rounded-lg px-2 py-2 text-center text-sm font-medium text-primary hover:bg-white"
                >
                  View all notifications
                </Link>
              </div>
            </div>
          ) : null}
        </div>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => {
              setMenuOpen((v) => !v);
              setBellOpen(false);
            }}
            className="flex items-center gap-2 rounded-lg py-1.5 pl-1.5 pr-2 hover:bg-slate-100"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
              {getInitials(user.firstName, user.lastName)}
            </span>
            <span className="hidden text-left sm:block">
              <span className="block max-w-[140px] truncate text-sm font-medium text-slate-800">
                {name}
              </span>
              <span className="block text-[11px] text-slate-500">{roleLabel(user.role)}</span>
            </span>
          </button>

          {menuOpen ? (
            <div className="absolute right-0 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
              <div className="border-b border-slate-100 px-3 py-2">
                <p className="truncate text-sm font-medium text-slate-900">{name}</p>
                <p className="truncate text-xs text-slate-500">{user.email}</p>
              </div>
              <Link
                href="/profile"
                className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                onClick={() => setMenuOpen(false)}
              >
                <UserRound className="h-4 w-4" />
                Profile
              </Link>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-sm text-rose-600 hover:bg-rose-50"
                onClick={() => void logout()}
                disabled={loggingOut}
              >
                <LogOut className="h-4 w-4" />
                {loggingOut ? "Signing out..." : "Sign out"}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
