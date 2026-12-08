export const DEFAULT_SIGNUP_CREDITS = 5;

/** Invalid or absent configuration uses the small trial, not a full paid pack. */
export function configuredSignupCredits(raw: string | undefined): number {
  if (raw === undefined || !/^\d+$/.test(raw.trim())) return DEFAULT_SIGNUP_CREDITS;
  const amount = Number(raw.trim());
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : DEFAULT_SIGNUP_CREDITS;
}

type RequestedGrant = { userId: string; amount: number; reason: string; externalRef: string };
type RecordedGrant = { userId: string; amount: number; reason: string };
/** Signup grants are one-time per user, regardless of later changes to trial size.
 * All other grants (including Stripe checkout) require the exact original amount.
 */
export function existingGrantMatches(request: RequestedGrant, existing: RecordedGrant): boolean {
  if (existing.userId !== request.userId || existing.reason !== request.reason) return false;
  if (request.reason === "signup_grant" && request.externalRef === "signup_grant:" + request.userId) return existing.amount > 0;
  return existing.amount === request.amount;
}
