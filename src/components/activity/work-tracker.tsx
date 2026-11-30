"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CirclePause, CirclePlay, Clock3, Eye, Square } from "lucide-react";
import { fetchJson, ApiError } from "@/lib/api-client";
import { formatDuration } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";

type Settings = {
  intervalMinutes: number;
  idleThresholdSeconds: number;
  screenshotEnabled: boolean;
  disclosureText: string;
};

type Session = {
  id: number;
  startedAt: string;
  status: string;
  screenshotConsent: boolean;
  screenShareGranted: boolean;
};

type ConsentState = {
  disclosureText: string;
  canTrack: boolean;
  canScreenshot: boolean;
  consent: { activityConsent: boolean; screenshotConsent: boolean } | null;
};

type IntervalCounters = {
  mouseClickCount: number;
  keyboardCount: number;
  mouseMoveCount: number;
  activeSeconds: number;
  idleSeconds: number;
};

const emptyCounters = (): IntervalCounters => ({
  mouseClickCount: 0,
  keyboardCount: 0,
  mouseMoveCount: 0,
  activeSeconds: 0,
  idleSeconds: 0,
});

export function WorkTracker({ onSessionChange }: { onSessionChange?: () => void }) {
  const [consent, setConsent] = useState<ConsentState | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [activityConsent, setActivityConsent] = useState(true);
  const [screenshotConsent, setScreenshotConsent] = useState(false);
  const [disclosureAccepted, setDisclosureAccepted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [intervalElapsed, setIntervalElapsed] = useState(0);
  const [liveCounters, setLiveCounters] = useState<IntervalCounters>(emptyCounters());
  const [capturing, setCapturing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [screenShareActive, setScreenShareActive] = useState(false);

  const countersRef = useRef<IntervalCounters>(emptyCounters());
  const lastInteractionRef = useRef<number>(Date.now());
  const intervalStartRef = useRef<Date>(new Date());
  const idleSegmentsRef = useRef<
    Array<{ idleStartedAt: string; idleEndedAt?: string | null; idleSeconds: number; reason?: string }>
  >([]);
  const idleOpenRef = useRef<{ startedAt: number } | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const settingsRef = useRef<Settings | null>(null);
  const pausedRef = useRef(false);
  const flushInFlight = useRef(false);

  const loadState = useCallback(async () => {
    const [consentData, sessionData] = await Promise.all([
      fetchJson<ConsentState>("/api/activity/consent"),
      fetchJson<{ session: Session | null; settings: Settings }>("/api/activity/sessions"),
    ]);
    setConsent(consentData);
    setSettings(sessionData.settings);
    settingsRef.current = sessionData.settings;
    setSession(sessionData.session);
    sessionRef.current = sessionData.session;
    setPaused(sessionData.session?.status === "PAUSED");
    pausedRef.current = sessionData.session?.status === "PAUSED";
    if (sessionData.session) {
      intervalStartRef.current = new Date();
      lastInteractionRef.current = Date.now();
    }
  }, []);

  useEffect(() => {
    void loadState().catch((err) =>
      setError(err instanceof ApiError ? err.message : "Failed to load tracker")
    );
  }, [loadState]);

  const stopScreenShare = useCallback(() => {
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScreenShareActive(false);
  }, []);

  const captureScreenshot = useCallback(async (workSessionId: number) => {
    if (!mediaStreamRef.current || !sessionRef.current?.screenshotConsent) return null;
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return null;

    setCapturing(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png", 0.92)
      );
      if (!blob) return null;

      const form = new FormData();
      form.append("screenshot", blob, `screenshot-${Date.now()}.png`);
      form.append("workSessionId", String(workSessionId));
      form.append("capturedAt", new Date().toISOString());
      form.append("source", "BROWSER_SCREEN_SHARE");
      const saved = await fetchJson<{ id: number }>("/api/activity/screenshots", {
        method: "POST",
        body: form,
      });
      return saved.id;
    } catch {
      return null;
    } finally {
      setTimeout(() => setCapturing(false), 1200);
    }
  }, []);

  const flushInterval = useCallback(async (force = false) => {
    const currentSession = sessionRef.current;
    const currentSettings = settingsRef.current;
    if (!currentSession || !currentSettings || flushInFlight.current) return;
    if (pausedRef.current && !force) return;

    const now = new Date();
    const started = intervalStartRef.current;
    const elapsedMs = now.getTime() - started.getTime();
    const minMs = currentSettings.intervalMinutes * 60 * 1000;
    if (!force && elapsedMs < minMs - 1500) return;

    flushInFlight.current = true;
    try {
      if (idleOpenRef.current) {
        const idleSeconds = Math.round((Date.now() - idleOpenRef.current.startedAt) / 1000);
        idleSegmentsRef.current.push({
          idleStartedAt: new Date(idleOpenRef.current.startedAt).toISOString(),
          idleEndedAt: now.toISOString(),
          idleSeconds,
          reason: "NO_INTERACTION",
        });
        countersRef.current.idleSeconds += idleSeconds;
        idleOpenRef.current = null;
      }

      let screenshotId: number | null = null;
      if (
        currentSession.screenshotConsent &&
        currentSettings.screenshotEnabled &&
        mediaStreamRef.current
      ) {
        screenshotId = await captureScreenshot(currentSession.id);
      }

      const payload = {
        workSessionId: currentSession.id,
        intervalStart: started.toISOString(),
        intervalEnd: now.toISOString(),
        ...countersRef.current,
        isPaused: pausedRef.current,
        trackingScope: mediaStreamRef.current ? "SCREEN_SHARE" : "BROWSER_TAB",
        screenshotId,
        idleSegments: idleSegmentsRef.current,
      };

      await fetchJson("/api/activity/intervals", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      countersRef.current = emptyCounters();
      idleSegmentsRef.current = [];
      intervalStartRef.current = new Date();
      lastInteractionRef.current = Date.now();
      setLiveCounters(emptyCounters());
      setIntervalElapsed(0);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save activity interval");
    } finally {
      flushInFlight.current = false;
    }
  }, [captureScreenshot]);

  // Interaction listeners — counts only, never key content
  useEffect(() => {
    if (!session || session.status === "ENDED") return;

    const markInteraction = (type: "click" | "key" | "move") => {
      if (pausedRef.current) return;
      const now = Date.now();
      if (idleOpenRef.current) {
        const idleSeconds = Math.round((now - idleOpenRef.current.startedAt) / 1000);
        idleSegmentsRef.current.push({
          idleStartedAt: new Date(idleOpenRef.current.startedAt).toISOString(),
          idleEndedAt: new Date(now).toISOString(),
          idleSeconds,
          reason: "NO_INTERACTION",
        });
        countersRef.current.idleSeconds += idleSeconds;
        idleOpenRef.current = null;
      }
      lastInteractionRef.current = now;
      if (type === "click") countersRef.current.mouseClickCount += 1;
      if (type === "key") countersRef.current.keyboardCount += 1;
      if (type === "move") countersRef.current.mouseMoveCount += 1;
      setLiveCounters({ ...countersRef.current });
    };

    const onClick = () => markInteraction("click");
    const onKey = () => markInteraction("key");
    let moveThrottle = 0;
    const onMove = () => {
      const now = Date.now();
      if (now - moveThrottle < 250) return;
      moveThrottle = now;
      markInteraction("move");
    };

    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousemove", onMove, true);

    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousemove", onMove, true);
    };
  }, [session]);

  // Timers: elapsed, idle detection, interval flush
  useEffect(() => {
    if (!session) return;
    const startedAt = new Date(session.startedAt).getTime();

    const tick = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
      setIntervalElapsed(
        Math.floor((Date.now() - intervalStartRef.current.getTime()) / 1000)
      );

      if (pausedRef.current) return;

      const idleThreshold = (settingsRef.current?.idleThresholdSeconds || 60) * 1000;
      const since = Date.now() - lastInteractionRef.current;
      if (since >= idleThreshold && !idleOpenRef.current) {
        idleOpenRef.current = { startedAt: lastInteractionRef.current + idleThreshold };
      }

      if (!idleOpenRef.current) {
        countersRef.current.activeSeconds += 1;
      }
      setLiveCounters({ ...countersRef.current });

      const minMs = (settingsRef.current?.intervalMinutes || 10) * 60 * 1000;
      if (Date.now() - intervalStartRef.current.getTime() >= minMs) {
        void flushInterval(false);
      }
    }, 1000);

    return () => window.clearInterval(tick);
  }, [session, flushInterval]);

  useEffect(() => {
    return () => stopScreenShare();
  }, [stopScreenShare]);

  async function ensureConsent() {
    if (consent?.canTrack) return true;
    setConsentOpen(true);
    return false;
  }

  async function saveConsentAndMaybeStart(requestScreenShare: boolean) {
    setBusy(true);
    setError(null);
    try {
      if (!disclosureAccepted || !activityConsent) {
        setError("Please accept the disclosure and activity consent to continue.");
        return;
      }
      await fetchJson("/api/activity/consent", {
        method: "POST",
        body: JSON.stringify({
          activityConsent,
          screenshotConsent,
          disclosureAccepted: true,
        }),
      });
      setConsent({
        disclosureText: consent?.disclosureText || settings?.disclosureText || "",
        canTrack: true,
        canScreenshot: screenshotConsent,
        consent: { activityConsent, screenshotConsent },
      });
      setConsentOpen(false);
      await startWorkSession(requestScreenShare && screenshotConsent);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save consent");
    } finally {
      setBusy(false);
    }
  }

  async function requestScreenShare() {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 1 },
        audio: false,
      });
      mediaStreamRef.current = stream;
      if (!videoRef.current) {
        videoRef.current = document.createElement("video");
        videoRef.current.muted = true;
        videoRef.current.playsInline = true;
      }
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        stopScreenShare();
        setMessage("Screen sharing stopped. Tracking continues for this browser tab only.");
      });
      setScreenShareActive(true);
      return true;
    } catch {
      setMessage("Screen share not granted. Tracking will continue for this browser tab only.");
      return false;
    }
  }

  async function startWorkSession(withScreenShare: boolean) {
    let screenShareGranted = false;
    if (withScreenShare) {
      screenShareGranted = await requestScreenShare();
    }

    const result = await fetchJson<{ session: Session; settings: Settings }>(
      "/api/activity/sessions",
      {
        method: "POST",
        body: JSON.stringify({ screenShareGranted }),
      }
    );
    setSession(result.session);
    sessionRef.current = result.session;
    setSettings(result.settings);
    settingsRef.current = result.settings;
    setPaused(false);
    pausedRef.current = false;
    countersRef.current = emptyCounters();
    idleSegmentsRef.current = [];
    intervalStartRef.current = new Date();
    lastInteractionRef.current = Date.now();
    setLiveCounters(emptyCounters());
    setMessage(
      screenShareGranted
        ? "Work session started with authorized screen capture."
        : "Work session started. Browser-tab activity tracking is active."
    );
    onSessionChange?.();
  }

  async function startWork(withScreenShare: boolean) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const ok = await ensureConsent();
      if (!ok) {
        setConsentOpen(true);
        return;
      }
      await startWorkSession(withScreenShare);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to start work");
      stopScreenShare();
    } finally {
      setBusy(false);
    }
  }

  async function togglePause() {
    if (!session) return;
    setBusy(true);
    try {
      const action = paused ? "resume" : "pause";
      const updated = await fetchJson<Session>(`/api/activity/sessions/${session.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      setSession(updated);
      sessionRef.current = updated;
      setPaused(action === "pause");
      pausedRef.current = action === "pause";
      setMessage(action === "pause" ? "Tracking paused." : "Tracking resumed.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update session");
    } finally {
      setBusy(false);
    }
  }

  async function endWork() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await flushInterval(true);
      await fetchJson(`/api/activity/sessions/${session.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "end" }),
      });
      stopScreenShare();
      setSession(null);
      sessionRef.current = null;
      setPaused(false);
      pausedRef.current = false;
      setElapsed(0);
      setIntervalElapsed(0);
      setLiveCounters(emptyCounters());
      setMessage("Work session ended. Attendance and activity records saved.");
      onSessionChange?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to end work");
    } finally {
      setBusy(false);
    }
  }

  const intervalMinutes = settings?.intervalMinutes || 10;
  const tracking = Boolean(session && !paused);

  return (
    <>
      <Card className="border-teal-200 bg-gradient-to-br from-white to-teal-50/40">
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div>
            <CardTitle>Start Work / Activity Tracking</CardTitle>
            <p className="mt-1 text-sm text-slate-500">
              Consent-based Upwork-style diary. Tracking never starts automatically on login.
            </p>
          </div>
          {tracking ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-rose-100 px-3 py-1 text-xs font-semibold text-rose-700">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-600" />
              Tracking active
            </span>
          ) : session ? (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700">
              Paused
            </span>
          ) : (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
              Idle
            </span>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? <Alert variant="error">{error}</Alert> : null}
          {message ? <Alert>{message}</Alert> : null}

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Session timer</div>
              <div className="mt-1 flex items-center gap-2 text-xl font-semibold">
                <Clock3 className="h-4 w-4 text-teal-700" />
                {formatDuration(elapsed)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Current {intervalMinutes}m interval</div>
              <div className="mt-1 text-xl font-semibold">{formatDuration(intervalElapsed)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Mouse / Keyboard</div>
              <div className="mt-1 text-xl font-semibold">
                {liveCounters.mouseClickCount} / {liveCounters.keyboardCount}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Moves / Active</div>
              <div className="mt-1 text-xl font-semibold">
                {liveCounters.mouseMoveCount} / {formatDuration(liveCounters.activeSeconds)}
              </div>
            </div>
          </div>

          {capturing ? (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              <Camera className="h-4 w-4" />
              Screenshot capture in progress…
            </div>
          ) : null}

          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-600">
            Browser tracking is limited to this HRMS tab. Full-desktop mouse/keyboard/screenshot
            capture requires an installed desktop tracker and explicit permission. Typed characters
            are never recorded.
          </div>

          <div className="flex flex-wrap gap-2">
            {!session ? (
              <>
                <Button
                  loading={busy}
                  onClick={() => void startWork(false)}
                >
                  <CirclePlay className="mr-2 h-4 w-4" />
                  Start Work
                </Button>
                <Button
                  variant="secondary"
                  loading={busy}
                  onClick={() => void startWork(true)}
                >
                  <Eye className="mr-2 h-4 w-4" />
                  Start Work + Screenshots
                </Button>
              </>
            ) : (
              <>
                <Button variant="secondary" loading={busy} onClick={() => void togglePause()}>
                  {paused ? (
                    <>
                      <CirclePlay className="mr-2 h-4 w-4" />
                      Resume
                    </>
                  ) : (
                    <>
                      <CirclePause className="mr-2 h-4 w-4" />
                      Pause
                    </>
                  )}
                </Button>
                <Button variant="danger" loading={busy} onClick={() => void endWork()}>
                  <Square className="mr-2 h-4 w-4" />
                  End Work
                </Button>
                {!screenShareActive && session.screenshotConsent ? (
                  <Button
                    variant="secondary"
                    onClick={() => void requestScreenShare()}
                  >
                    Enable screen share
                  </Button>
                ) : null}
              </>
            )}
            <a href="/work-diary">
              <Button variant="ghost">Open Work Diary</Button>
            </a>
          </div>
        </CardContent>
      </Card>

      <Modal
        open={consentOpen}
        onClose={() => setConsentOpen(false)}
        title="Monitoring disclosure & consent"
        description="Required before activity tracking can start."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConsentOpen(false)}>
              Cancel
            </Button>
            <Button loading={busy} onClick={() => void saveConsentAndMaybeStart(screenshotConsent)}>
              Accept & Start Work
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-slate-600">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 leading-6">
            {consent?.disclosureText || settings?.disclosureText}
          </div>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={disclosureAccepted}
              onChange={(e) => setDisclosureAccepted(e.target.checked)}
            />
            <span>I have read and understand the monitoring disclosure.</span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={activityConsent}
              onChange={(e) => setActivityConsent(e.target.checked)}
            />
            <span>
              I consent to mouse/keyboard activity counting during work sessions I start (no
              keystroke content recording).
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={screenshotConsent}
              onChange={(e) => setScreenshotConsent(e.target.checked)}
            />
            <span>
              I consent to authorized screenshot capture every {intervalMinutes} minutes when I
              grant screen sharing.
            </span>
          </label>
        </div>
      </Modal>
    </>
  );
}
