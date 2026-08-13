import assert from "node:assert/strict";
import test from "node:test";

import { getPreparationDescriptor } from "../src/registries/preparation.ts";
import { isRegisteredModuleRenderer } from "../src/registries/modules.ts";
import { resolveActionDefinition } from "../src/registries/actions.ts";
import { scenarioPacks } from "../src/scenario/registry.ts";

test("every installed module renderer resolves through the generic renderer registry", () => {
  for (const pack of scenarioPacks) {
    for (const packModule of pack.modules) {
      assert.equal(isRegisteredModuleRenderer(packModule.renderer), true, `${pack.id}:${packModule.renderer}`);
    }
  }
});

test("preparation descriptors preserve declared commit links without guessing", () => {
  const navy = scenarioPacks.find((pack) => pack.id === "navy-jag-career")!;
  const congress = scenarioPacks.find((pack) => pack.id === "congressional-office")!;

  const reply = getPreparationDescriptor(navy, "reply_message");
  const memo = getPreparationDescriptor(congress, "draft_memo");

  assert.equal(reply.commitActionId, "send_message");
  assert.equal(resolveActionDefinition(navy, reply.commitActionId!).explicitConfirmation, true);
  assert.equal(memo.commitActionId, null);
  assert.equal(memo.kind, "document");
});

test("consequential actions prepare and commit through the same action ID", () => {
  for (const pack of scenarioPacks) {
    for (const action of pack.actions.filter((candidate) => ["commit", "live_scene"].includes(candidate.category))) {
      const descriptor = getPreparationDescriptor(pack, action.id);
      assert.equal(descriptor.commitActionId, action.id);
      assert.equal(descriptor.explicitConfirmation, resolveActionDefinition(pack, action.id).explicitConfirmation);
    }
  }
});

test("preparation descriptors require only client-writable fields", () => {
  const navy = scenarioPacks.find((pack) => pack.id === "navy-jag-career")!;
  const turn = getPreparationDescriptor(navy, "core.scene_turn");

  assert.deepEqual(turn.requiredFields, ["playerText"]);
});
