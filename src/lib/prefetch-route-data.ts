import { fetchJson } from "@/lib/api-client";
import { DASHBOARD_CACHE_TTL_MS, LIST_CACHE_TTL_MS, REF_CACHE_TTL_MS } from "@/lib/client-cache";

/** Warm client GET cache when hovering a nav link (pairs with router.prefetch). */
const ROUTE_API_WARMUP: Record<string, Array<{ url: string; ttl: number }>> = {
  "/dashboard": [
    { url: "/api/dashboard/stats", ttl: DASHBOARD_CACHE_TTL_MS },
    { url: "/api/dashboard/charts", ttl: DASHBOARD_CACHE_TTL_MS },
  ],
  "/employees": [
    { url: "/api/employees?page=1&pageSize=10", ttl: LIST_CACHE_TTL_MS },
    { url: "/api/departments", ttl: REF_CACHE_TTL_MS },
  ],
  "/management-team": [
    { url: "/api/employees?status=ACTIVE&pageSize=200&includeSuperAdmin=1", ttl: LIST_CACHE_TTL_MS },
  ],
  "/attendance": [
    {
      url: (() => {
        const now = new Date();
        return `/api/attendance?view=monthly&month=${now.getMonth() + 1}&year=${now.getFullYear()}&pageSize=5000&lite=1`;
      })(),
      ttl: LIST_CACHE_TTL_MS,
    },
  ],
  "/leaves": [
    { url: "/api/leaves?", ttl: LIST_CACHE_TTL_MS },
    { url: "/api/leaves/types", ttl: REF_CACHE_TTL_MS },
  ],
  "/saturday-schedule": [
    {
      url: (() => {
        const now = new Date();
        return `/api/saturday-schedule?view=assignments&month=${now.getMonth() + 1}&year=${now.getFullYear()}`;
      })(),
      ttl: LIST_CACHE_TTL_MS,
    },
  ],
  "/calendar": [
    {
      url: (() => {
        const now = new Date();
        return `/api/saturday-schedule?view=calendar&month=${now.getMonth() + 1}&year=${now.getFullYear()}`;
      })(),
      ttl: LIST_CACHE_TTL_MS,
    },
  ],
  "/payroll": [
    {
      url: (() => {
        const now = new Date();
        return `/api/payroll?year=${now.getFullYear()}&month=${now.getMonth() + 1}&lite=1`;
      })(),
      ttl: LIST_CACHE_TTL_MS,
    },
  ],
  "/recruitment": [
    { url: "/api/candidates?lite=1", ttl: LIST_CACHE_TTL_MS },
    { url: "/api/technologies", ttl: REF_CACHE_TTL_MS },
    { url: "/api/job-openings?status=OPEN", ttl: LIST_CACHE_TTL_MS },
  ],
  "/resumes": [
    { url: "/api/candidates?pageSize=50&lite=1", ttl: LIST_CACHE_TTL_MS },
    { url: "/api/technologies?counts=1", ttl: REF_CACHE_TTL_MS },
  ],
  "/assets": [
    { url: "/api/assets?pageSize=50", ttl: LIST_CACHE_TTL_MS },
    { url: "/api/assets/stats", ttl: LIST_CACHE_TTL_MS },
    { url: "/api/assets/categories", ttl: REF_CACHE_TTL_MS },
  ],
  "/documents": [
    { url: "/api/company-documents?", ttl: LIST_CACHE_TTL_MS },
    { url: "/api/document-categories", ttl: REF_CACHE_TTL_MS },
  ],
  "/salaries": [
    { url: "/api/salaries", ttl: LIST_CACHE_TTL_MS },
    { url: "/api/employees?lite=1&pageSize=100", ttl: REF_CACHE_TTL_MS },
  ],
  "/notifications": [{ url: "/api/notifications?pageSize=50", ttl: LIST_CACHE_TTL_MS }],
  "/my-salary": [
    { url: "/api/salaries", ttl: LIST_CACHE_TTL_MS },
    { url: "/api/payroll?history=1&months=12", ttl: LIST_CACHE_TTL_MS },
  ],
  "/my-documents": [{ url: "/api/document-generator/documents", ttl: LIST_CACHE_TTL_MS }],
  "/document-generator": [
    { url: "/api/employees?lite=1&pageSize=50", ttl: REF_CACHE_TTL_MS },
    { url: "/api/document-generator/templates", ttl: REF_CACHE_TTL_MS },
    { url: "/api/document-generator/letterhead", ttl: REF_CACHE_TTL_MS },
  ],
};

const warmed = new Set<string>();

export function prefetchRouteData(href: string) {
  if (typeof window === "undefined") return;
  if (warmed.has(href)) return;
  const entries = ROUTE_API_WARMUP[href];
  if (!entries?.length) return;
  warmed.add(href);
  for (const { url, ttl } of entries) {
    void fetchJson(url, { cacheTtlMs: ttl }).catch(() => undefined);
  }
}
