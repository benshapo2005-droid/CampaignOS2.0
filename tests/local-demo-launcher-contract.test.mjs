import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Windows launcher supervises loopback backend and never deploys", async () => {
  const launcher = await readFile("scripts/local-demo/Start-SimulationOSDemo.ps1", "utf8");
  assert.match(launcher, /127\.0\.0\.1:8788\/healthz/);
  assert.match(launcher, /Start-Process/);
  assert.match(launcher, /-WindowStyle Hidden/);
  assert.match(launcher, /Stop-Process/);
  assert.doesNotMatch(launcher, /wrangler|cloudflare|d1|r2|deploy|publish/i);
});

test("local demo artifacts are ignored", async () => {
  const ignore = await readFile(".gitignore", "utf8");
  assert.match(ignore, /^\/artifacts\/local-demo\/$/m);
});
