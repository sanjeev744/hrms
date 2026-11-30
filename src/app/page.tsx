"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { fetchJson } from "@/lib/api-client";
import { PageLoader } from "@/components/ui/spinner";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await fetchJson("/api/auth/me");
        if (!cancelled) router.replace("/dashboard");
      } catch {
        if (!cancelled) router.replace("/login");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return <PageLoader label="Redirecting..." />;
}
