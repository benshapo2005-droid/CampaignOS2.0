import assert from "node:assert/strict";
import test from "node:test";

import {
  LOCAL_DEMO_ACTOR,
  LOCAL_DEMO_CAMPAIGN_ID,
  createLocalDemoComposition,
} from "../tools/local-demo/composition.ts";

test("local demo creates the same role-safe Navy JAG seed every launch", async () => {
  const first = await createLocalDemoComposition();
  const second = await createLocalDemoComposition();
  const firstCampaign = await first.service.openCampaign(first.actor, first.campaignId);
  const secondCampaign = await second.service.openCampaign(second.actor, second.campaignId);

  assert.equal(first.campaignId, LOCAL_DEMO_CAMPAIGN_ID);
  assert.equal(second.campaignId, LOCAL_DEMO_CAMPAIGN_ID);
  assert.deepEqual(firstCampaign, secondCampaign);
  assert.equal(firstCampaign.scenarioPackId, "navy-jag-career");
  assert.equal(firstCampaign.scenarioPackVersion, "0.1.0");
  assert.equal("hiddenGMState" in firstCampaign, false);
});

test("local demo uses a fixed local-preview identity", async () => {
  const composition = await createLocalDemoComposition();
  const bootstrap = await composition.service.listCampaigns(LOCAL_DEMO_ACTOR);
  assert.equal(bootstrap.actor.source, "local_preview");
  assert.equal(bootstrap.campaigns.length, 1);
  assert.equal(bootstrap.campaigns[0]?.id, LOCAL_DEMO_CAMPAIGN_ID);
});
