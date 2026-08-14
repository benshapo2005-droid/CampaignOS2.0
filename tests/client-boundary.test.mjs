import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

const clientFiles = [
  "app/components/SimulationApp.tsx",
  "app/components/simulation/SimulationApp.tsx",
  "app/components/simulation/developer/DeveloperMode.tsx",
  "app/components/simulation/scenes/LiveScene.tsx",
  "app/components/simulation/preparation/PreparationPanel.tsx",
  "src/client/api.ts",
  "src/client/types.ts",
  "src/client/useSimulationController.ts",
];

test("client simulation sources never depend on authoritative CampaignState", async () => {
  for (const file of clientFiles) {
    const source = await readFile(file, "utf8");
    assert.equal(/\bCampaignState\b/.test(source), false, `${file} imports authoritative state`);
  }
});

test("Developer Mode diagnostics are loaded only by an explicit controller action", async () => {
  const source = await readFile("src/client/useSimulationController.ts", "utf8");
  assert.match(source, /openDeveloperMode[\s\S]*developerSnapshot/);
  const ordinaryOpen = source.match(/openCampaign[\s\S]*?\n  }/m)?.[0] ?? "";
  assert.doesNotMatch(ordinaryOpen, /developerSnapshot/);
});

test("production browser bundles exclude server-only domain executors", async () => {
  const assetNames = await readdir("dist/client/assets");
  const javascript = assetNames.filter((name) => name.endsWith(".js"));
  const bundles = await Promise.all(
    javascript.map((name) => readFile(`dist/client/assets/${name}`, "utf8")),
  );
  const combined = bundles.join("\n");

  for (const serverSymbol of [
    "CorrespondenceService",
    "DependencyService",
    "Only a trusted world resolver may resolve an external dependency",
    "campaign_secrets",
  ]) {
    assert.equal(combined.includes(serverSymbol), false, `${serverSymbol} leaked into the browser bundle`);
  }
});

test("client simulation dependency closure excludes the exact scenario registry and content files", async () => {
  const closure = await runtimeDependencyClosure("app/components/simulation/SimulationApp.tsx");

  assert.equal(closure.has("src/scenario/registry.ts"), false);
  assert.equal([...closure].some((file) => file.startsWith("scenarios/")), false);
});

async function runtimeDependencyClosure(entry) {
  const visited = new Set();
  const visit = async (file) => {
    const normalized = file.replaceAll("\\", "/");
    if (visited.has(normalized)) return;
    visited.add(normalized);
    const source = await readFile(normalized, "utf8");
    const imports = [
      ...source.matchAll(/(?:import(?!\s+type\b)[\s\S]*?from|export\s+[^;]*?from)\s+["']([^"']+)["']/g),
    ].map((match) => match[1]).filter((specifier) => specifier.startsWith("."));
    for (const specifier of imports) {
      const base = path.posix.normalize(path.posix.join(path.posix.dirname(normalized), specifier));
      const resolved = await resolveSourceFile(base);
      if (resolved) await visit(resolved);
    }
  };
  await visit(entry);
  return visited;
}

async function resolveSourceFile(base) {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}/index.ts`, `${base}/index.tsx`]) {
    try {
      await readFile(candidate, "utf8");
      return candidate;
    } catch {
      // Try the next source extension.
    }
  }
  return null;
}
