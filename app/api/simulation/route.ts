import { requireActor } from "../../../src/adapters/authentication.ts";
import { CatchUpClockSchedulerAdapter } from "../../../src/adapters/clock-scheduler.ts";
import { D1PersistenceAdapter } from "../../../src/adapters/persistence.ts";
import { R2FileStorageAdapter } from "../../../src/adapters/file-storage.ts";
import { applicationErrorResponse, parseSimulationCommand } from "../../../src/application/http.ts";
import {
  DefaultSimulationApplicationService,
  type SimulationApplicationService,
} from "../../../src/application/simulation-service.ts";
import { projectPackCatalogForLegacyClient } from "../../../src/projections/legacy-pack.ts";
import { scenarioPackDefaultVersions } from "../../../src/scenario/registry.ts";

export const dynamic = "force-dynamic";

export function createRouteHandlers(service: SimulationApplicationService) {
  return {
    async GET(request: Request) {
      try {
        const actor = requireActor(request);
        const campaignId = new URL(request.url).searchParams.get("campaignId");
        const data = campaignId
          ? { campaign: await service.openCampaign(actor, campaignId) }
          : legacyBootstrap(await service.listCampaigns(actor));
        return Response.json(
          data,
        );
      } catch (error) {
        return applicationErrorResponse(error);
      }
    },

    async POST(request: Request) {
      try {
        const actor = requireActor(request);
        const command = parseSimulationCommand(await request.json());
        switch (command.operation) {
          case "create":
            return Response.json({ campaign: await service.createCampaign(actor, command.input) }, { status: 201 });
          case "import":
            return Response.json({ campaign: await service.importCampaign(actor, command.serialized) }, { status: 201 });
          case "export":
            return Response.json({ serialized: await service.exportPlayerCampaign(actor, command.campaignId) });
          case "ownerBackup":
            return Response.json({ serialized: await service.exportCampaign(actor, command.campaignId) });
          case "commit":
            return Response.json(await service.commit(actor, command));
          case "advance":
            return Response.json(await service.advanceTime(actor, command));
          case "ai":
            return Response.json({ proposal: await service.requestAI(actor, command) });
          case "developerSnapshot":
            return Response.json({ developerSnapshot: await service.getDeveloperSnapshot(actor, command.campaignId) });
        }
      } catch (error) {
        return applicationErrorResponse(error);
      }
    },
  };
}

function legacyBootstrap(bootstrap: Awaited<ReturnType<SimulationApplicationService["listCampaigns"]>>) {
  return {
    ...bootstrap,
    packs: projectPackCatalogForLegacyClient(bootstrap.packs, scenarioPackDefaultVersions),
  };
}

const handlers = createRouteHandlers(
  new DefaultSimulationApplicationService({
    persistence: new D1PersistenceAdapter(),
    scheduler: new CatchUpClockSchedulerAdapter(),
    fileStorage: new R2FileStorageAdapter(),
  }),
);

export const GET = handlers.GET;
export const POST = handlers.POST;
