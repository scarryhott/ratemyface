/** Bounded, explicit user preference edits shared by web and MCP. */
export function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
const blockedKeys = new Set(["__proto__", "prototype", "constructor", "user_id", "userId", "consent_personalization", "consent_history"]);
function safeKey(key: string) { return /^[\p{L}\p{N} _.-]{1,80}$/u.test(key) && !blockedKeys.has(key); }
function safeValue(value: unknown, depth = 0): boolean {
  if (depth > 4) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return value.length <= 2000 && !/^data:(image|application)\//i.test(value);
  if (Array.isArray(value)) return value.length <= 30 && value.every(v => safeValue(v, depth + 1));
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    return entries.length <= 30 && entries.every(([k,v]) => safeKey(k) && safeValue(v, depth + 1));
  }
  return false;
}
export function validatePreferenceEdit(input: unknown) {
  const body = record(input);
  if (body.consent_personalization !== true) return { ok:false as const, error:"consent_required" };
  const preferences = record(body.preferences);
  const entries = Object.entries(preferences);
  if (!entries.length || entries.length > 30 || !entries.every(([k,v])=>safeKey(k)&&safeValue(v)) ||
      JSON.stringify(preferences).length > 16000) return { ok:false as const, error:"invalid_preferences" };
  return { ok:true as const, preferences };
}
/** Keep unedited keys, including existing structured preferences, and merge nested preference keys. */
export function mergeProfile(base: unknown, patch: unknown) {
  const old = record(base), next = record(patch);
  const merged: Record<string,unknown> = { ...old, ...next };
  if (Object.prototype.hasOwnProperty.call(next,"preferences")) {
    if (next.preferences && typeof next.preferences === "object" && !Array.isArray(next.preferences)) {
      merged.preferences = { ...record(old.preferences), ...record(next.preferences) };
    }
  }
  return merged;
}
export function safeRecommendationUrl(value: unknown) {
  if (typeof value !== "string") return null;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : null; } catch { return null; }
}
