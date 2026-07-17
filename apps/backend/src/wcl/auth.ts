// WCL OAuth2 (client credentials). Token is cached in memory and reused until shortly
// before expiry, so we don't request a new token per call (start.md §3).
import { env } from "../env.js";

const TOKEN_URL = "https://www.warcraftlogs.com/oauth/token";

interface CachedToken {
  accessToken: string;
  expiresAt: number; // epoch ms
}

let cached: CachedToken | null = null;

// Refresh a little before the real expiry to avoid using a token that expires mid-request.
const EXPIRY_SKEW_MS = 60_000;

interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number; // seconds
}

export async function getAccessToken(): Promise<string> {
  const now = Date.now();
  if (cached && cached.expiresAt - EXPIRY_SKEW_MS > now) {
    return cached.accessToken;
  }

  const basic = Buffer.from(
    `${env.WCL_CLIENT_ID}:${env.WCL_CLIENT_SECRET}`,
  ).toString("base64");

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `WCL token request failed: ${res.status} ${res.statusText} ${text}`,
    );
  }

  const data = (await res.json()) as TokenResponse;
  cached = {
    accessToken: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  return cached.accessToken;
}

// For tests / forcing a refresh.
export function clearTokenCache(): void {
  cached = null;
}
