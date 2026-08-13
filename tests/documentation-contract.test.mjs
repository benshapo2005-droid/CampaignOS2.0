import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("architecture documentation names every trusted-core extension boundary", async () => {
  const docs = await Promise.all([
    readFile("docs/architecture-decisions.md", "utf8"),
    readFile("docs/campaign-schema-policy.md", "utf8"),
    readFile("docs/action-extension-guide.md", "utf8"),
  ]).then((parts) => parts.join("\n"));

  for (const required of [
    "PlayerCampaignProjection",
    "DeveloperSnapshot",
    "resolveActionDefinition",
    "validateActionCommand",
    "campaign migration",
    "Scenario Pack migration",
    "D1 migration",
  ]) {
    assert.match(docs, new RegExp(required));
  }
});
