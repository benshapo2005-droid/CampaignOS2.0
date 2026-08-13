import type { AuthenticatedActor } from "../../../../src/adapters/authentication.ts";
import { authenticateCloudflareAccess } from "../../../../src/adapters/cloudflare-access-authentication.ts";
import { CatchUpClockSchedulerAdapter } from "../../../../src/adapters/clock-scheduler.ts";
import { R2FileStorageAdapter } from "../../../../src/adapters/file-storage.ts";
import { D1PersistenceAdapter } from "../../../../src/adapters/persistence.ts";
import {
  parseSimulationCommand,
} from "../../../../src/application/http.ts";
import {
  API_VERSION,
  v1ErrorResponse,
  v1SuccessResponse,
} from "../../../../src/application/http-v1.ts";
import {
  DefaultSimulationApplicationService,
  type SimulationApplicationService,
} from "../../../../src/application/simulation-service.ts";
import { isRecord, issue, StructuredValidationError } from "../../../../src/schemas/validation.ts";
import { NativeCapabilityUnavailableError } from "../../../../src/application/errors.ts";
import { projectPackForNativeClient } from "../../../../src/projections/native-pack.ts";

export const dynamic = "force-dynamic";
export { API_VERSION };

type Authenticator = (request: Request) => AuthenticatedActor | Promise<AuthenticatedActor>;
type RequestIdFactory = () => string;

export function createV1SimulationRouteHandlers(
  service: SimulationApplicationService,
  authenticate: Authenticator = authenticateCloudflareAccess,
  requestIdFactory: RequestIdFactory = () => crypto.randomUUID(),
) {
  return {
    async GET(request: Request) {
      const requestId = requestIdFactory();
      try {
        const actor = await authenticate(request);
        const campaignId = new URL(request.url).searchParams.get("campaignId");
        const data = campaignId
          ? { campaign: await service.openCampaign(actor, campaignId) }
          : nativeBootstrap(await service.listCampaigns(actor));
        return v1SuccessResponse(requestId, data);
      } catch (error) {
        return v1ErrorResponse(requestId, error);
      }
    },

    async POST(request: Request) {
      const requestId = requestIdFactory();
      try {
        const actor = await authenticate(request);
        const body: unknown = await request.json();
        if (isPrepareOperation(body)) {
          const preparation = await service.prepareAction(
            actor,
            requiredString(body.campaignId, "campaignId"),
            requiredString(body.actionId, "actionId"),
          );
          return v1SuccessResponse(requestId, { preparation });
        }

        const command = parseSimulationCommand(body);
        switch (command.operation) {
          case "create":
            return v1SuccessResponse(requestId, { campaign: await service.createCampaign(actor, command.input) }, 201);
          case "import":
            return v1SuccessResponse(requestId, { campaign: await service.importCampaign(actor, command.serialized) }, 201);
          case "export":
            return v1SuccessResponse(requestId, { serialized: await service.exportPlayerCampaign(actor, command.campaignId) });
          case "ownerBackup":
            return v1SuccessResponse(requestId, { serialized: await service.exportCampaign(actor, command.campaignId) });
          case "commit":
            return v1SuccessResponse(requestId, await service.commit(actor, command));
          case "advance":
            return v1SuccessResponse(requestId, await service.advanceTime(actor, command));
          case "ai":
            if (command.role === "director") {
              throw new NativeCapabilityUnavailableError("Director AI requires a server-authorized GM capability");
            }
            return v1SuccessResponse(requestId, { proposal: await service.requestAI(actor, command) });
          case "developerSnapshot":
            throw new NativeCapabilityUnavailableError("Developer diagnostics are not available through native API v1");
        }
      } catch (error) {
        return v1ErrorResponse(requestId, error);
      }
    },
  };
}

function nativeBootstrap(bootstrap: Awaited<ReturnType<SimulationApplicationService["listCampaigns"]>>) {
  return {
    ...bootstrap,
    packs: bootstrap.packs.map(projectPackForNativeClient),
  };
}

function isPrepareOperation(value: unknown): value is Record<string, unknown> & { operation: "prepare" } {
  return isRecord(value) && value.operation === "prepare";
}

function requiredString(value: unknown, path: string) {
  if (typeof value === "string" && value.trim()) return value.trim();
  throw new StructuredValidationError([issue(path, "invalid_string", `${path} must be a non-empty string`)]);
}

const handlers = createV1SimulationRouteHandlers(
  new DefaultSimulationApplicationService({
    persistence: new D1PersistenceAdapter(),
    scheduler: new CatchUpClockSchedulerAdapter(),
    fileStorage: new R2FileStorageAdapter(),
  }),
);

export const GET = handlers.GET;
export const POST = handlers.POST;
