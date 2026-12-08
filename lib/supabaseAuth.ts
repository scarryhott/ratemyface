import { NextRequest } from "next/server";
import { userForAccessToken } from "./oauthBridge";

export type AuthenticatedUser = {
  id: string;
  email?: string;
};

function supabaseUrl(): string | null {
  return process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || null;
}

function supabasePublishableKey(): string | null {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    null
  );
}

export function supabaseOAuthConfigured(): boolean {
  return Boolean(supabaseUrl());
}

export async function currentOAuthUser(request: NextRequest): Promise<AuthenticatedUser | null> {
  const auth = request.headers.get("authorization") || "";
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1];

  if (process.env.GPT_ACTION_SECRET && token === process.env.GPT_ACTION_SECRET) return null;

  // Preferred path for ChatGPT Actions: Rate My Face's OAuth bridge token.
  try {
    const bridged = await userForAccessToken(token);
    if (bridged) return { id: bridged.id };
  } catch {
    // Database/OAuth bridge may not be configured yet; fall through to direct Supabase token validation.
  }

  return currentSupabaseUser(request);
}

/** Validate a first-party Supabase session only, not a legacy GPT or MCP token. */
export async function currentSupabaseUser(request: NextRequest): Promise<AuthenticatedUser | null> {
  const match = (request.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1];
  const url = supabaseUrl();
  const key = supabasePublishableKey();
  if (!url || !key) return null;
  const response = await fetch(`${url.replace(/\/$/, "")}/auth/v1/user`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${token}`
    },
    cache: "no-store"
  });
  if (!response.ok) return null;
  const data = await response.json().catch(() => ({}));
  const id = typeof data?.id === "string" ? data.id : "";
  if (!id) return null;
  return { id, email: typeof data?.email === "string" ? data.email : undefined };
}

export function legacyActionAuthorized(request: NextRequest): boolean {
  const expected = process.env.GPT_ACTION_SECRET;
  return Boolean(expected && request.headers.get("authorization") === `Bearer ${expected}`);
}

export async function actionOrOAuthAuthorized(request: NextRequest): Promise<boolean> {
  if (legacyActionAuthorized(request)) return true;
  return Boolean(await currentOAuthUser(request));
}
