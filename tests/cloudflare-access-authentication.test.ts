import assert from "node:assert/strict";
import test from "node:test";

import {
  CloudflareAccessAuthenticationAdapter,
} from "../src/adapters/cloudflare-access-authentication.ts";
import { AuthenticationRequiredError } from "../src/adapters/authentication.ts";

const issuer = "https://simulation-test.cloudflareaccess.com";
const audience = "aud-simulation-os";
const now = 2_000_000_000;

test("Access authentication verifies RS256 and derives identity only from signed claims", async () => {
  const fixture = await jwtFixture();
  const adapter = new CloudflareAccessAuthenticationAdapter({
    issuer,
    audience,
    fetch: fixture.fetch,
    nowSeconds: () => now,
  });
  const request = new Request("https://api.simulation.test/api/v1/simulation", {
    headers: {
      "cf-access-jwt-assertion": fixture.token,
      "oai-authenticated-user-email": "forged@example.com",
    },
  });

  const actor = await adapter.authenticate(request);

  assert.equal(actor.email, "owner@example.com");
  assert.equal(actor.id, "owner@example.com");
  assert.equal(actor.platformAccountId, "access-user-1");
  assert.equal(actor.source, "cloudflare_access");
});

test("Access authentication rejects wrong issuer, audience, expiry, and signature", async () => {
  const fixture = await jwtFixture();
  const adapter = new CloudflareAccessAuthenticationAdapter({
    issuer,
    audience,
    fetch: fixture.fetch,
    nowSeconds: () => now,
  });
  const cases = [
    await fixture.sign({ iss: "https://attacker.invalid" }),
    await fixture.sign({ aud: ["other-application"] }),
    await fixture.sign({ exp: now - 1 }),
    `${fixture.token.slice(0, -2)}aa`,
  ];

  for (const token of cases) {
    await assert.rejects(
      () => adapter.authenticate(new Request("https://api.simulation.test", {
        headers: { "cf-access-jwt-assertion": token },
      })),
      AuthenticationRequiredError,
    );
  }
});

test("Access authentication rejects tokens without a verified user email", async () => {
  const fixture = await jwtFixture();
  const token = await fixture.sign({ email: undefined });
  const adapter = new CloudflareAccessAuthenticationAdapter({
    issuer,
    audience,
    fetch: fixture.fetch,
    nowSeconds: () => now,
  });

  await assert.rejects(
    () => adapter.authenticate(new Request("https://api.simulation.test", {
      headers: { "cf-access-jwt-assertion": token },
    })),
    AuthenticationRequiredError,
  );
});

async function jwtFixture() {
  const keys = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const publicJwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
  const baseClaims: Record<string, unknown> = {
    iss: issuer,
    aud: [audience],
    exp: now + 300,
    nbf: now - 5,
    iat: now - 5,
    sub: "access-user-1",
    email: "Owner@Example.com",
    type: "app",
  };
  const sign = async (overrides: Record<string, unknown>) => {
    const header = encodeJson({ alg: "RS256", kid: "key-1", typ: "JWT" });
    const claims = { ...baseClaims, ...overrides };
    for (const [key, value] of Object.entries(claims)) if (value === undefined) delete claims[key];
    const payload = encodeJson(claims);
    const signed = `${header}.${payload}`;
    const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keys.privateKey, new TextEncoder().encode(signed));
    return `${signed}.${base64Url(new Uint8Array(signature))}`;
  };
  return {
    token: await sign({}),
    sign,
    fetch: async () => Response.json({ keys: [{ ...publicJwk, kid: "key-1", alg: "RS256", use: "sig" }] }),
  };
}

function encodeJson(value: unknown) {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function base64Url(bytes: Uint8Array) {
  return Buffer.from(bytes).toString("base64url");
}
