import type { AuthenticatedActor } from "../adapters/authentication.ts";
import { NativeCapabilityUnavailableError } from "./errors.ts";
import { parseSimulationCommand } from "./http.ts";
import { API_VERSION, v1ErrorResponse, v1SuccessResponse } from "./http-v1.ts";
import type { SimulationApplicationService } from "./simulation-service.ts";
import { projectPackForNativeClient } from "../projections/native-pack.ts";
import { isRecord, issue, StructuredValidationError } from "../schemas/validation.ts";

export type SimulationAuthenticator =
  (request: Request) => AuthenticatedActor | Promise<AuthenticatedActor>;
export type RequestIdFactory = () => string;

export function createV1SimulationRouteHandlers(
  service: SimulationApplicationService,
  authenticate: SimulationAuthenticator,
  requestIdFactory: RequestIdFactory = () => crypto.randomUUID(),
) {
  return {
    async GET(request: Request): Promise<Response> {
      return handleGet(service, authenticate, requestIdFactory, request);
    },
    async POST(request: Request): Promise<Response> {
      return handlePost(service, authenticate, requestIdFactory, request);
    },
  };
}

async function handleGet(
  service: SimulationApplicationService,
  authenticate: SimulationAuthenticator,
  requestIdFactory: RequestIdFactory,
  request: Request,
): Promise<Response> {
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
}

async function handlePost(
  service: SimulationApplicationService,
  authenticate: SimulationAuthenticator,
  requestIdFactory: RequestIdFactory,
  request: Request,
): Promise<Response> {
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
}

function nativeBootstrap(bootstrap: Awaited<ReturnType<SimulationApplicationService["listCampaigns"]>>) {
  const { defaultVersions, ...clientBootstrap } = bootstrap;
  return {
    ...clientBootstrap,
    packs: bootstrap.packs.map((pack) =>
      projectPackForNativeClient(pack, defaultVersions[pack.id] === pack.version)
    ),
  };
}

function isPrepareOperation(value: unknown): value is Record<string, unknown> & { operation: "prepare" } {
  return isRecord(value) && value.operation === "prepare";
}

function requiredString(value: unknown, path: string) {
  if (typeof value === "string" && value.trim()) return value.trim();
  throw new StructuredValidationError([issue(path, "invalid_string", `${path} must be a non-empty string`)]);
}

export { API_VERSION };
