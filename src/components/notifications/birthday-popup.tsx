"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Cake, ChevronLeft, ChevronRight, PartyPopper, X } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { getInitials } from "@/lib/utils";

type BirthdayPerson = {
  id: number;
  name: string;
  profileImage?: string | null;
  department?: string | null;
  designation?: string | null;
  birthdayLabel?: string;
};

const PRESET_WISHES = [
  "Happy Birthday! Wishing you a wonderful year ahead filled with success and joy.",
  "Many happy returns of the day! Hope your birthday is as amazing as you are.",
  "Happy Birthday! May your day be filled with happiness, success, and wonderful moments.",
];

function dismissKey(date: string) {
  return `hrms-birthday-popup-dismissed-${date}`;
}

export function BirthdayPopup() {
  const [people, setPeople] = useState<BirthdayPerson[]>([]);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [wishOpen, setWishOpen] = useState(false);
  const [message, setMessage] = useState(PRESET_WISHES[2]);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [today, setToday] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await fetchJson<{ birthdays: BirthdayPerson[]; date: string }>(
        "/api/celebrations/today"
      );
      const date = data.date || new Date().toISOString().slice(0, 10);
      setToday(date);
      if (typeof window !== "undefined" && localStorage.getItem(dismissKey(date))) {
        setOpen(false);
        setPeople(data.birthdays || []);
        return;
      }
      setPeople(data.birthdays || []);
      setOpen((data.birthdays || []).length > 0);
      setIndex(0);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    // Defer so primary page content loads first
    const t = window.setTimeout(() => void load(), 2500);
    return () => window.clearTimeout(t);
  }, [load]);

  const current = people[index] || null;

  const photo = useMemo(() => {
    if (!current?.profileImage) return null;
    if (current.profileImage.startsWith("http") || current.profileImage.startsWith("/")) {
      return current.profileImage;
    }
    return `/api/files/${current.profileImage}`;
  }, [current]);

  function dismiss() {
    if (today) localStorage.setItem(dismissKey(today), "1");
    setOpen(false);
    setWishOpen(false);
  }

  async function sendWish() {
    if (!current) return;
    setSending(true);
    setError(null);
    setStatus(null);
    try {
      await fetchJson("/api/celebrations/wishes", {
        method: "POST",
        body: JSON.stringify({
          toEmployeeId: current.id,
          message,
          wishType: "BIRTHDAY",
        }),
      });
      setStatus("Wishes sent successfully!");
      setWishOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send wishes");
    } finally {
      setSending(false);
    }
  }

  if (!open || !current) return null;

  return (
    <div className="pointer-events-none fixed right-4 top-20 z-50 w-[min(100vw-2rem,360px)]">
      <div className="pointer-events-auto overflow-hidden rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-rose-50 shadow-xl shadow-amber-100/60">
        <div className="flex items-start justify-between gap-2 border-b border-amber-100 px-4 py-3">
          <div className="flex items-center gap-2 text-amber-800">
            <PartyPopper className="h-5 w-5 text-amber-500" />
            <p className="text-sm font-semibold">Happy Birthday!</p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-700"
            aria-label="Close birthday popup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="relative">
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photo}
                  alt={current.name}
                  className="h-14 w-14 rounded-full object-cover ring-2 ring-amber-200"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-sm font-semibold text-amber-800 ring-2 ring-amber-200">
                  {getInitials(current.name.split(" ")[0], current.name.split(" ")[1])}
                </div>
              )}
              <span className="absolute -bottom-1 -right-1 rounded-full bg-white p-1 shadow">
                <Cake className="h-3.5 w-3.5 text-rose-500" />
              </span>
            </div>
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-900">{current.name}</p>
              <p className="truncate text-xs text-slate-500">
                {[current.designation, current.department].filter(Boolean).join(" · ") ||
                  "Team member"}
              </p>
            </div>
          </div>

          <p className="mt-3 text-sm leading-6 text-slate-700">
            Wishing <span className="font-semibold">{current.name}</span> a very Happy Birthday!
            May your day be filled with happiness, success, and wonderful moments.
          </p>

          {status ? <p className="mt-2 text-xs font-medium text-emerald-600">{status}</p> : null}
          {error ? <p className="mt-2 text-xs font-medium text-rose-600">{error}</p> : null}

          {wishOpen ? (
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {PRESET_WISHES.map((wish) => (
                  <button
                    key={wish}
                    type="button"
                    onClick={() => setMessage(wish)}
                    className="rounded-full border border-amber-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 hover:border-amber-400"
                  >
                    Use preset
                  </button>
                ))}
              </div>
              <textarea
                className="min-h-[84px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <div className="flex gap-2">
                <Button size="sm" loading={sending} onClick={() => void sendWish()}>
                  Send Wishes
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setWishOpen(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex items-center justify-between gap-2">
              <Button size="sm" onClick={() => setWishOpen(true)}>
                Send Wishes
              </Button>
              {people.length > 1 ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="rounded-lg p-1.5 hover:bg-white"
                    onClick={() => setIndex((i) => (i - 1 + people.length) % people.length)}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs text-slate-500">
                    {index + 1}/{people.length}
                  </span>
                  <button
                    type="button"
                    className="rounded-lg p-1.5 hover:bg-white"
                    onClick={() => setIndex((i) => (i + 1) % people.length)}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
