#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(path, "utf8");
const pin = (await read("clients/godot/.godot-version")).trim();
assert.equal(pin, "4.7.1-stable", "Godot engine pin drifted");

const project = await read("clients/godot/project.godot");
assert.match(project, /run\/main_scene="res:\/\/scenes\/main\.tscn"/);
assert.match(project, /config\/features=PackedStringArray\("4\.7"\)/);

const preset = await read("clients/godot/export_presets.cfg");
assert.match(preset, /name="Windows Desktop"/);
assert.match(preset, /platform="Windows Desktop"/);
assert.match(preset, /binary_format\/architecture="x86_64"/);
assert.match(preset, /codesign\/enable=false/);
assert.match(preset, /application\/modify_resources=false/);
assert.match(preset, /ssh_remote_deploy\/enabled=false/);

const required = [
  "clients/godot/scenes/sign_in.tscn",
  "clients/godot/scenes/campaign_hub.tscn",
  "clients/godot/scenes/campaign_shell.tscn",
  "clients/godot/scenes/action_review.tscn",
  "clients/godot/scenes/parity_workspace.tscn",
  "clients/godot/scripts/net/dto_decoder.gd",
  "clients/godot/scripts/net/api_client.gd",
  "clients/godot/scripts/auth/oauth_coordinator.gd",
  "clients/godot/scripts/ui/parity_workspace.gd",
];
await Promise.all(required.map(read));

const credentialPattern = /(service[_-]?token|client[_-]?secret|openai[_-]?api[_-]?key)\s*[=:]\s*["'][^"']+/i;
for (const path of required) {
  assert.doesNotMatch(await read(path), credentialPattern, `${path} contains credential-like material`);
}

console.log("Godot project verification passed: pinned Windows project, required scenes, no deployment or embedded credentials");
