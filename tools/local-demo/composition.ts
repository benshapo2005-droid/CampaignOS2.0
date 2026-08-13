import seed from "../../fixtures/local-demo/navy-jag.json" with { type: "json" };
import type { AuthenticatedActor } from "../../src/adapters/authentication.ts";
import { CatchUpClockSchedulerAdapter } from "../../src/adapters/clock-scheduler.ts";
import { MemoryPersistenceAdapter } from "../../src/adapters/memory-persistence.ts";
import { orchestrateAI } from "../../src/ai/orchestrator.ts";
import { DefaultSimulationApplicationService } from "../../src/application/simulation-service.ts";

export const LOCAL_DEMO_CAMPAIGN_ID = seed.campaignId;
export const LOCAL_DEMO_ACTOR: AuthenticatedActor = {
  id: "local-demo-owner",
  email: "local-demo@simulation-os.invalid",
  displayName: "Local Demo Operator",
  source: "local_preview",
  platformAccountId: null,
  identityEvidence: [{
    kind: "local_preview",
    value: "local-demo-owner",
    source: "local_preview",
  }],
};

export async function createLocalDemoComposition() {
  if (seed.fixtureVersion !== 1) throw new Error("Unsupported local demo fixture version");
  const persistence = new MemoryPersistenceAdapter({ ownerIdFactory: () => "owner-local-demo" });
  const service = new DefaultSimulationApplicationService({
    persistence,
    scheduler: new CatchUpClockSchedulerAdapter(),
    aiOrchestrator: orchestrateAI,
    campaignIdFactory: () => LOCAL_DEMO_CAMPAIGN_ID,
  });
  const campaign = await service.createCampaign(LOCAL_DEMO_ACTOR, seed.create);
  return { actor: LOCAL_DEMO_ACTOR, service, campaignId: campaign.campaignId };
}
