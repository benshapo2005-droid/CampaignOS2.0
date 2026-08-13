import { authenticateCloudflareAccess } from "../../../../src/adapters/cloudflare-access-authentication.ts";
import { CatchUpClockSchedulerAdapter } from "../../../../src/adapters/clock-scheduler.ts";
import { R2FileStorageAdapter } from "../../../../src/adapters/file-storage.ts";
import { D1PersistenceAdapter } from "../../../../src/adapters/persistence.ts";
import {
  API_VERSION,
  createV1SimulationRouteHandlers,
} from "../../../../src/application/simulation-http-handler.ts";
import {
  DefaultSimulationApplicationService,
} from "../../../../src/application/simulation-service.ts";

export const dynamic = "force-dynamic";
export { API_VERSION };

const handlers = createV1SimulationRouteHandlers(
  new DefaultSimulationApplicationService({
    persistence: new D1PersistenceAdapter(),
    scheduler: new CatchUpClockSchedulerAdapter(),
    fileStorage: new R2FileStorageAdapter(),
  }),
  authenticateCloudflareAccess,
);

export const GET = handlers.GET;
export const POST = handlers.POST;
