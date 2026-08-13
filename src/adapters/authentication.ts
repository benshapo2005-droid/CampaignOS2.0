export type AuthenticatedActor = {
  id: string;
  email: string;
  displayName: string;
  source: "sites_header" | "cloudflare_access" | "local_preview";
  platformAccountId: string | null;
  identityEvidence: IdentityEvidence[];
};

export type IdentityEvidence = {
  kind: "platform_account" | "verified_email" | "local_preview";
  value: string;
  source: AuthenticatedActor["source"];
};

export interface AuthenticationAdapter {
  authenticate(request: Request): AuthenticatedActor | null;
}

export class SitesHeaderAuthenticationAdapter implements AuthenticationAdapter {
  authenticate(request: Request): AuthenticatedActor | null {
    const email = request.headers.get("oai-authenticated-user-email")?.trim();
    const platformAccountId = request.headers.get("oai-authenticated-user-id")?.trim() || null;
    const encodedName = request.headers.get("oai-authenticated-user-full-name");
    const encoding = request.headers.get("oai-authenticated-user-full-name-encoding");
    const displayName =
      encodedName && encoding === "percent-encoded-utf-8" ? safeDecode(encodedName) : null;
    if (email) {
      const normalizedEmail = email.toLowerCase();
      const identityEvidence: IdentityEvidence[] = [];
      if (platformAccountId) {
        identityEvidence.push({
          kind: "platform_account",
          value: platformAccountId,
          source: "sites_header",
        });
      }
      identityEvidence.push({
        kind: "verified_email",
        value: normalizedEmail,
        source: "sites_header",
      });
      return {
        id: normalizedEmail,
        email: normalizedEmail,
        displayName: displayName ?? email,
        source: "sites_header",
        platformAccountId,
        identityEvidence,
      };
    }

    const hostname = new URL(request.url).hostname;
    if (hostname === "terminal.local" || hostname === "localhost" || hostname === "127.0.0.1") {
      return {
        id: "local-preview@simulation-os.invalid",
        email: "local-preview@simulation-os.invalid",
        displayName: "Local Preview Operator",
        source: "local_preview",
        platformAccountId: null,
        identityEvidence: [
          {
            kind: "local_preview",
            value: "local-preview@simulation-os.invalid",
            source: "local_preview",
          },
        ],
      };
    }
    return null;
  }
}

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export function requireActor(request: Request): AuthenticatedActor {
  const actor = new SitesHeaderAuthenticationAdapter().authenticate(request);
  if (!actor) throw new AuthenticationRequiredError();
  return actor;
}

export class AuthenticationRequiredError extends Error {
  status = 401;
}
