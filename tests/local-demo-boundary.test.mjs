import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("local demo composition imports no live adapters or provider clients", async () => {
  const files = await Promise.all([
    readFile("tools/local-demo/composition.ts", "utf8"),
    readFile("tools/local-demo/http-server.ts", "utf8"),
    readFile("src/application/simulation-http-handler.ts", "utf8"),
  ]).then((parts) => parts.join("\n"));
  assert.doesNotMatch(files, /D1PersistenceAdapter|R2FileStorageAdapter|authenticateCloudflareAccess|OpenAI/);
  assert.match(files, /127\.0\.0\.1/);
});
