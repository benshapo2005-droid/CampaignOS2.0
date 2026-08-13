import {
  AuthenticationRequiredError,
  type AuthenticatedActor,
  type IdentityEvidence,
} from "./authentication.ts";

type AccessAuthenticationOptions = {
  issuer: string;
  audience: string;
  fetch?: typeof fetch;
  nowSeconds?: () => number;
};

type JwtHeader = { alg?: unknown; kid?: unknown; typ?: unknown };
type JwtClaims = {
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  nbf?: unknown;
  email?: unknown;
  sub?: unknown;
  type?: unknown;
};

type JsonWebKeyWithMetadata = JsonWebKey & { kid?: string; alg?: string; use?: string };

export class CloudflareAccessAuthenticationAdapter {
  private readonly issuer: string;
  private readonly audience: string;
  private readonly fetcher: typeof fetch;
  private readonly nowSeconds: () => number;
  private cachedKeys: { expiresAt: number; keys: JsonWebKeyWithMetadata[] } | null = null;
  private lastUnknownKidRefreshAt = Number.NEGATIVE_INFINITY;

  constructor(options: AccessAuthenticationOptions) {
    this.issuer = options.issuer.replace(/\/$/, "");
    this.audience = options.audience.trim();
    this.fetcher = options.fetch ?? fetch;
    this.nowSeconds = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
    const issuerUrl = new URL(this.issuer);
    if (issuerUrl.protocol !== "https:" || !this.audience) {
      throw new Error("Cloudflare Access issuer and audience must be configured");
    }
  }

  async authenticate(request: Request): Promise<AuthenticatedActor> {
    try {
      const token = request.headers.get("cf-access-jwt-assertion")?.trim();
      if (!token) throw new AuthenticationRequiredError();
      const parsed = parseJwt(token);
      if (parsed.header.alg !== "RS256" || typeof parsed.header.kid !== "string" || !parsed.header.kid) {
        throw new AuthenticationRequiredError();
      }
      const key = await this.keyFor(parsed.header.kid);
      const publicKey = await crypto.subtle.importKey(
        "jwk",
        key,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      const verified = await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        publicKey,
        parsed.signature,
        new TextEncoder().encode(parsed.signed),
      );
      if (!verified) throw new AuthenticationRequiredError();
      return this.actorFromClaims(parsed.claims);
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) throw error;
      throw new AuthenticationRequiredError();
    }
  }

  private actorFromClaims(claims: JwtClaims): AuthenticatedActor {
    const now = this.nowSeconds();
    const audiences = typeof claims.aud === "string"
      ? [claims.aud]
      : Array.isArray(claims.aud) && claims.aud.every((value) => typeof value === "string")
        ? claims.aud
        : [];
    if (
      claims.iss !== this.issuer ||
      !audiences.includes(this.audience) ||
      typeof claims.exp !== "number" ||
      claims.exp <= now ||
      (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > now)) ||
      claims.type !== "app" ||
      typeof claims.email !== "string" ||
      !claims.email.trim()
    ) {
      throw new AuthenticationRequiredError();
    }
    const email = claims.email.trim().toLowerCase();
    const platformAccountId = typeof claims.sub === "string" && claims.sub.trim() ? claims.sub.trim() : null;
    const identityEvidence: IdentityEvidence[] = [
      ...(platformAccountId ? [{
        kind: "platform_account" as const,
        value: platformAccountId,
        source: "cloudflare_access" as const,
      }] : []),
      { kind: "verified_email", value: email, source: "cloudflare_access" },
    ];
    return {
      id: email,
      email,
      displayName: email,
      source: "cloudflare_access",
      platformAccountId,
      identityEvidence,
    };
  }

  private async keyFor(kid: string) {
    let keys = await this.keys(false);
    let key = keys.find((candidate) => candidate.kid === kid && candidate.alg === "RS256" && candidate.use === "sig");
    const now = this.nowSeconds();
    if (!key && now - this.lastUnknownKidRefreshAt >= 30) {
      this.lastUnknownKidRefreshAt = now;
      keys = await this.keys(true);
      key = keys.find((candidate) => candidate.kid === kid && candidate.alg === "RS256" && candidate.use === "sig");
    }
    if (!key) throw new AuthenticationRequiredError();
    return key;
  }

  private async keys(forceRefresh: boolean) {
    const now = this.nowSeconds();
    if (!forceRefresh && this.cachedKeys && this.cachedKeys.expiresAt > now) return this.cachedKeys.keys;
    const response = await this.fetcher(`${this.issuer}/cdn-cgi/access/certs`, {
      headers: { accept: "application/json" },
    });
    if (!response.ok) throw new AuthenticationRequiredError();
    const body = await response.json() as { keys?: unknown };
    if (!Array.isArray(body.keys)) throw new AuthenticationRequiredError();
    const keys = body.keys.filter((candidate): candidate is JsonWebKeyWithMetadata =>
      typeof candidate === "object" && candidate !== null
    );
    this.cachedKeys = { expiresAt: now + 300, keys };
    return keys;
  }
}

let runtimeAdapter: CloudflareAccessAuthenticationAdapter | null = null;

export async function authenticateCloudflareAccess(request: Request) {
  if (!runtimeAdapter) {
    const runtime = await import("cloudflare:workers");
    const env = runtime.env as unknown as {
      ACCESS_TEAM_DOMAIN?: string;
      ACCESS_AUDIENCE?: string;
    };
    if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUDIENCE) {
      throw new Error("Cloudflare Access authentication is not configured");
    }
    runtimeAdapter = new CloudflareAccessAuthenticationAdapter({
      issuer: env.ACCESS_TEAM_DOMAIN,
      audience: env.ACCESS_AUDIENCE,
    });
  }
  return runtimeAdapter.authenticate(request);
}

function parseJwt(token: string) {
  const segments = token.split(".");
  if (segments.length !== 3 || segments.some((segment) => !segment)) throw new AuthenticationRequiredError();
  const [encodedHeader, encodedClaims, encodedSignature] = segments;
  return {
    header: decodeJson(encodedHeader) as JwtHeader,
    claims: decodeJson(encodedClaims) as JwtClaims,
    signature: decodeBase64Url(encodedSignature),
    signed: `${encodedHeader}.${encodedClaims}`,
  };
}

function decodeJson(segment: string) {
  try {
    return JSON.parse(new TextDecoder().decode(decodeBase64Url(segment))) as unknown;
  } catch {
    throw new AuthenticationRequiredError();
  }
}

function decodeBase64Url(value: string) {
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
  } catch {
    throw new AuthenticationRequiredError();
  }
}
