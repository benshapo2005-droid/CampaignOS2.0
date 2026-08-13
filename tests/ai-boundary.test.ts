import assert from "node:assert/strict";
import test from "node:test";

import { assembleAIContext, orchestrateAI } from "../src/ai/orchestrator.ts";

test("player-facing AI contexts omit hidden GM state", () => {
  const context = assembleAIContext("sceneActor", {
    task: "Respond to the player",
    campaign: {
      simulationTime: "2030-01-01T10:00:00Z",
      playerRole: "Desk Officer",
      selectedRecord: { id: "scene-1" },
      recentEvents: [{ type: "scene.started" }],
      hiddenGMState: { npcMotive: "withhold approval" },
    },
  });

  assert.equal("hiddenGMState" in context, false);
  assert.deepEqual(context.recentEvents, [{ type: "scene.started" }]);
});

test("open action interpretation returns a proposal and never an authoritative mutation", async () => {
  const result = await orchestrateAI({
    role: "openActionInterpreter",
    task: "Email the counterpart and ask for a briefing tomorrow",
    context: {
      simulationTime: "2030-01-01T10:00:00Z",
      playerRole: "Legislative Staffer",
      availableActions: [
        { id: "send_outreach", label: "Send Outreach", category: "commit" },
        { id: "conduct_meeting", label: "Conduct Meeting", category: "live_scene" },
      ],
    },
  });

  assert.equal(result.authority, "proposal_only");
  assert.equal(result.role, "openActionInterpreter");
  assert.equal("statePatch" in result, false);
  assert.equal(result.output.actionClass, "commit");
});

test("scene actor supplies only NPC and environment output", async () => {
  const result = await orchestrateAI({
    role: "sceneActor",
    task: "I need the review completed today.",
    context: {
      simulationTime: "2030-01-01T10:00:00Z",
      playerRole: "Junior Judge Advocate",
      participant: "Supervisor",
      purpose: "Case review",
    },
  });

  assert.equal(result.authority, "proposal_only");
  assert.equal(typeof result.output.npcText, "string");
  assert.equal("playerText" in result.output, false);
});
