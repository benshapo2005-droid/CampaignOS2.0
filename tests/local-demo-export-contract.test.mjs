import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("only the local demo export preset carries the demo feature", async () => {
  const preset = await readFile("clients/godot/export_presets.cfg", "utf8");
  const blocks = preset.split(/\r?\n(?=\[preset\.\d+\])/);
  const standard = blocks.find((block) => block.includes('name="Windows Desktop"'));
  const demo = blocks.find((block) => block.includes('name="Local Demo Windows Desktop"'));
  assert.ok(standard);
  assert.ok(demo);
  assert.match(standard, /custom_features=""/);
  assert.match(demo, /custom_features="local_demo"/);
  assert.match(demo, /application\/product_name="Simulation OS Local Demo"/);
  assert.match(demo, /binary_format\/architecture="x86_64"/);
  assert.match(demo, /binary_format\/embed_pck=false/);
  assert.match(demo, /codesign\/enable=false/);
  assert.match(demo, /application\/modify_resources=false/);
  assert.match(demo, /ssh_remote_deploy\/enabled=false/);
});
