/** Normalize list API payloads that may be a bare array or { items | rows | ... }. */
export function unwrapList<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  if (!data || typeof data !== "object") return [];
  const obj = data as Record<string, unknown>;
  for (const key of ["items", "rows", "attendance", "leaves", "documents", "employees", "data"]) {
    if (Array.isArray(obj[key])) return obj[key] as T[];
  }
  return [];
}

export function unwrapEntity<T extends object>(data: unknown, key: string): T | null {
  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  if (key in obj && obj[key] && typeof obj[key] === "object") {
    return obj[key] as T;
  }
  return data as T;
}
