import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("local demo composition imports no live adapters or provider clients", async () => {
  const sources = await Promise.all([
    readFile("tools/local-demo/composition.ts", "utf8"),
    readFile("tools/local-demo/http-server.ts", "utf8"),
    readFile("src/application/simulation-http-handler.ts", "utf8"),
  ]);
  const source = sources.join("\n");
  const importDeclarations = sources.flatMap((part) =>
    [...part.matchAll(/^\s*import\b[\s\S]*?;\s*$/gm)].map((match) => match[0].trim())
  );
  const importSpecifiers = importDeclarations.map((declaration) => {
    const match = declaration.match(/(?:\bfrom\s+)?["']([^"']+)["']/);
    assert.ok(match, `could not read import specifier from ${declaration}`);
    return match[1];
  });

  assert.doesNotMatch(
    importDeclarations.join("\n"),
    /\b(?:D1PersistenceAdapter|R2FileStorageAdapter|authenticateCloudflareAccess)\b|open[._-]?ai|provider/i,
  );
  for (const specifier of importSpecifiers) {
    assert.doesNotMatch(
      specifier,
      /(?:^|\/)adapters\/(?:persistence|file-storage)\.ts$|cloudflare-access|cloudflare:workers|(?:^|[/._-])(?:d1|r2|deploy(?:ment)?|production|live-resource|worker)(?:[/._-]|$)|(?:^|[/._-])(?:openai|provider)(?:[/._-]|$)/i,
    );
  }
  assert.match(source, /127\.0\.0\.1/);
});
