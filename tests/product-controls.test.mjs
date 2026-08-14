import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("visible Phase 1 record controls are functional or honestly bounded", async () => {
  const source = await Promise.all([
    readFile("app/components/simulation/SimulationApp.tsx", "utf8"),
    readFile("app/components/simulation/modules/FilesModule.tsx", "utf8"),
  ]).then((parts) => parts.join("\n"));
  assert.match(source, /Link to work<\/button>/);
  assert.match(source, /getActionDeclaration\(pack, "core\.create_task"\)/);
  assert.match(source, /onClick=\{\(\) => onStartPrepared\(taskAction/);
  assert.match(source, /role="tab"[\s\S]{0,200}onClick=\{\(\) => setTab/);
  assert.match(source, /Upload file/);
  assert.match(source, /campaignFileDownloadUrl/);
  assert.match(source, /Delete/);
  assert.doesNotMatch(source, /binary upload and attachment lifecycle are deferred/);
});

test("storage failure has a distinct retryable recovery state", async () => {
  const sources = await Promise.all([
    readFile("src/client/useSimulationController.ts", "utf8"),
    readFile("app/components/simulation/SimulationApp.tsx", "utf8"),
  ]).then((parts) => parts.join("\n"));
  assert.match(sources, /STORAGE_UNAVAILABLE/);
  assert.match(sources, /Retry opening Simulation OS/);
});

test("React creation surfaces receive only configured default pack versions", async () => {
  const source = await readFile("app/components/simulation/SimulationApp.tsx", "utf8");

  assert.match(source, /const creationPacks = useMemo\(\(\) => creationScenarioPacks\(scenarioPacks\)/);
  assert.equal(source.match(/scenarioPacks=\{creationPacks\}/g)?.length, 2);
  assert.match(source, /key=\{scenarioPackKey\(candidate\)\}/);
  assert.match(source, /key=\{scenarioPackKey\(pack\)\}/);
  assert.match(source, /findScenarioPack\(scenarioPacks, campaign\.scenarioPackId, campaign\.scenarioPackVersion\)/);
});
